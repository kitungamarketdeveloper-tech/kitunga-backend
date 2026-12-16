import { BadRequestException,ConflictException,ForbiddenException,Inject,Injectable,NotFoundException,ServiceUnavailableException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type PaymentIntent } from '@prisma/client';
import { randomUUID,createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG,type AuthConfig } from '../auth/auth.config';
import { digest } from '../auth/auth.crypto';
import { AuthRateLimit } from '../auth/rate-limit.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { EscrowService } from '../escrow/escrow.service';
import { LedgerService } from '../ledger/ledger.service';
import { CommissionService } from '../wallet/commission.service';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentProvider } from './payment.provider';
import { envelopeHash,isCaptured,observedAmount,validProviderRef,verifiedMatch,type ProviderResult } from './payment.policy';
import type { PaymentStartDto,PaymentQuery,PaymentWebhookDto } from './payment.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
const view=(p:PaymentIntent,admin=false)=>({id:p.id,checkoutId:p.checkoutId,operatorCode:p.operatorCode,currency:p.currency,amount:p.amount.toString(),state:p.state,createdAt:p.createdAt,updatedAt:p.updatedAt,capturedAt:p.capturedAt,
 ...(admin?{provider:p.provider,providerReference:p.providerReference,journalId:p.journalId}:{}),requiresReview:p.state==='CAPTURED_REVIEW'||p.state==='UNKNOWN',logisticsEnabled:p.state==='CAPTURED'});
@Injectable()
export class PaymentService{
 constructor(private readonly db:PrismaService,private readonly ledger:LedgerService,private readonly commissions:CommissionService,private readonly inventory:InventoryService,private readonly provider:PaymentProvider,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly rate:AuthRateLimit,private readonly escrow:EscrowService=new EscrowService(db,ledger)){}
 private enabled(){if(!this.provider.enabled)throw new ServiceUnavailableException('Prestataire de paiement désactivé');}
 private async principal(tx:Tx,i:Identity,admin:boolean,write=false){
  if(i.role!==(admin?'ADMIN':'CUSTOMER'))throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==i.role)throw new UnauthorizedException();
  if(admin&&(!s.mfaVerifiedAt||!can(s.user,write?'payments.refresh':'payments.read')))throw new ForbiddenException();
 }
 private async locked<T>(i:Identity|undefined,admin:boolean,fn:(tx:Tx)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await this.ledger.lockInTransaction(tx);
   if(i){
    if(!admin)await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+i.userId},0))`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
    await this.principal(tx,i,admin,true);
   }
   return fn(tx);
  },{timeout:20000});
 }
 async start(i:Identity,checkoutId:string,d:PaymentStartDto){
  this.enabled();await this.rate.check('payment-start',i.userId,6,300);
  if(!/^\+243[1-9]\d{8}$/.test(d.payerPhone)||observedAmount(d.expectedAmount)===null)throw new BadRequestException('Paramètres de paiement invalides');
  const payerHash=digest(this.cfg.pepper,'payment-payer',d.payerPhone);
  const prepared=await this.locked(i,false,async tx=>{
   const c=await tx.checkout.findFirst({where:{id:checkoutId,customerId:i.userId},include:{payment:true}});
   if(!c)throw new NotFoundException();
   if(c.payment){
    const p=c.payment;
    if(p.requestId!==d.requestId||p.operatorCode!==d.operatorCode||p.payerHash!==payerHash||p.currency!==d.currency||p.amount!==BigInt(d.expectedAmount))throw new ConflictException('Paiement déjà initié : vérifier son statut, ne pas réessayer');
    return {p,replayed:true};
   }
   if(c.status!=='DELIVERY_QUOTED'||c.totalAmount===null||c.currency!==d.currency||c.totalAmount!==BigInt(d.expectedAmount))throw new ConflictException('Total du checkout modifié ou non payable');
   if(!await tx.mobileMoneyOperator.findFirst({where:{code:d.operatorCode,active:true}}))throw new ConflictException('Opérateur indisponible');
   await this.commissions.freezeForPaymentInTransaction(tx,c.id);
   const p=await tx.paymentIntent.create({data:{checkoutId:c.id,requestId:d.requestId,provider:this.provider.name,operatorCode:d.operatorCode,payerHash,currency:c.currency,amount:c.totalAmount,state:'INITIATING'}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:p.id,action:'PAYMENT_INITIATED',details:{checkoutId:c.id,currency:p.currency,amount:p.amount.toString(),operatorCode:p.operatorCode}}});
   return {p,replayed:false};
  });
  if(prepared.replayed)return {...view(prepared.p),replayed:true};
  const p=prepared.p;let ref:string|null=null;
  try{const result=await this.provider.start({id:p.id,currency:p.currency,amount:p.amount.toString(),operatorCode:p.operatorCode,payerPhone:d.payerPhone});if(validProviderRef(result.providerReference))ref=result.providerReference;}catch{/* unknown outcome, never resubmit automatically */}
  const finished=await this.locked(undefined,false,async tx=>{
   const row=await tx.paymentIntent.findUniqueOrThrow({where:{id:p.id}});
   if(row.state!=='INITIATING')return row;
   const duplicate=ref?await tx.paymentIntent.findFirst({where:{provider:row.provider,providerReference:ref,id:{not:row.id}}}):null;
   const saved=await tx.paymentIntent.update({where:{id:row.id},data:{state:ref&&!duplicate?'PENDING':'UNKNOWN',providerReference:ref&&!duplicate?ref:null}});
   await tx.accessAudit.create({data:{actorId:'SYSTEM',targetId:row.id,action:'PAYMENT_START_'+saved.state,details:{}}});
   return saved;
  });
  return {...view(finished),replayed:false};
 }
 private async lookup(i:Identity,id:string,admin:boolean,write=false){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,admin,write);
   const p=await tx.paymentIntent.findFirst({where:admin?{id}:{checkoutId:id,checkout:{customerId:i.userId}}});if(!p)throw new NotFoundException();return p;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async get(i:Identity,id:string,admin=false){return view(await this.lookup(i,id,admin),admin);}
 async list(i:Identity,q:PaymentQuery){return this.db.$transaction(async tx=>{
  await this.principal(tx,i,true);
  const where={state:q.state,currency:q.currency};
  const [items,total]=await Promise.all([tx.paymentIntent.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.paymentIntent.count({where})]);
  return {items:items.map(p=>view(p,true)),total,page:q.page,limit:q.limit};
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 async history(i:Identity,id:string,q:PaymentQuery){return this.db.$transaction(async tx=>{
  await this.principal(tx,i,true);if(!await tx.paymentIntent.findUnique({where:{id},select:{id:true}}))throw new NotFoundException();
  const where={paymentId:id};const [items,total]=await Promise.all([tx.paymentObservation.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.paymentObservation.count({where})]);
  return {items:items.map(({eventHash,observedAmount,...o})=>({...o,observedAmount:observedAmount?.toString()??null})),total,page:q.page,limit:q.limit};
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 private async check(p:PaymentIntent):Promise<ProviderResult>{
  this.enabled();if(p.provider!==this.provider.name)throw new ServiceUnavailableException('Prestataire historique indisponible');
  try{
   const r=await this.provider.check(p.id,p.providerReference);
   if(!r||!['PENDING','FAILED','SUCCESS','UNKNOWN'].includes(r.state)||typeof r.paymentId!=='string')return {state:'UNKNOWN',paymentId:p.id};
   return r;
  }catch{return {state:'UNKNOWN',paymentId:p.id};}
 }
 async refresh(i:Identity,id:string,admin=false){
  await this.rate.check('payment-refresh',i.userId,20,60);
  const p=await this.lookup(i,id,admin,true);const result=await this.check(p);
  const eventId=randomUUID();
  return this.apply(p.id,result,'REFRESH',eventId,createHash('sha256').update(eventId).digest('hex'),i,admin);
 }
 // Worker-only status inquiry; no initiation or forced result.
 async poll(id:string){
  const p=await this.db.paymentIntent.findUnique({where:{id}});
  if(!p||!this.provider.enabled||p.provider!==this.provider.name||!['INITIATING','PENDING','UNKNOWN','FAILED'].includes(p.state)||Date.now()-p.createdAt.getTime()<120000)return null;
  const r=await this.check(p),eventId=randomUUID();
  return this.apply(p.id,r,'REFRESH',eventId,createHash('sha256').update(eventId).digest('hex'));
 }
 async webhook(provider:string,e:PaymentWebhookDto,signature?:string){
  if(!this.provider.enabled||provider!==this.provider.name||!this.provider.verifyNotification(e,signature))throw new UnauthorizedException('Notification non authentifiée');
  await this.rate.check('payment-webhook',provider,300,60);
  const hash=envelopeHash(provider,e);
  const p=await this.db.paymentIntent.findFirst({where:{id:e.paymentId,provider}});if(!p)throw new NotFoundException();
  const prior=await this.db.paymentObservation.findUnique({where:{source_eventId:{source:'WEBHOOK',eventId:e.eventId}}});
  if(prior){if(prior.paymentId!==p.id||prior.eventHash!==hash)throw new ConflictException('Notification déjà utilisée');return {accepted:true,replayed:true};}
  const result=await this.check(p);
  const applied=await this.apply(p.id,result,'WEBHOOK',e.eventId,hash,undefined,false);
  return {accepted:true,replayed:applied.replayed};
 }
 private async apply(id:string,result:ProviderResult,source:'REFRESH'|'WEBHOOK',eventId:string,eventHash:string,i?:Identity,admin=false){
  return this.locked(i,admin,async tx=>{
   const p=await tx.paymentIntent.findFirst({where:{id,...(i&&!admin?{checkout:{customerId:i.userId}}:{})},include:{checkout:{include:{holds:{include:{reservation:true}},orders:{include:{commission:true,farmer:{select:{active:true,role:true,partnerProfiles:{where:{role:'FARMER'},select:{catalogEligible:true}}}}}}}}}});
   if(!p)throw new NotFoundException();
   const prior=await tx.paymentObservation.findUnique({where:{source_eventId:{source,eventId}}});
   if(prior){if(prior.paymentId!==id||prior.eventHash!==eventHash)throw new ConflictException('Notification déjà utilisée');return {...view(p,admin),replayed:true};}
   const ref=validProviderRef(result.providerReference)?result.providerReference:null,amount=observedAmount(result.amount);
   const duplicate=ref?await tx.paymentIntent.findFirst({where:{provider:p.provider,providerReference:ref,id:{not:id}},select:{id:true}}):null;
   const exact=verifiedMatch(p,result)&&!duplicate;
   let disposition:string,saved:PaymentIntent=p;
   if(isCaptured(p.state))disposition=result.state==='SUCCESS'&&exact?'ALREADY_CAPTURED':'TERMINAL_IGNORED';
   else if(result.state==='SUCCESS'&&exact){
    const c=p.checkout,now=new Date();
    const eligible=c.status==='DELIVERY_QUOTED'&&c.expiresAt>now&&c.holds.length>0&&c.holds.every(h=>h.reservation.status==='ACTIVE'&&h.reservation.expiresAt>now)&&c.orders.length>0&&c.orders.every(o=>o.commission&&o.farmer.active&&o.farmer.role==='FARMER'&&o.farmer.partnerProfiles[0]?.catalogEligible);
    // Record confirmed money even if the order is no longer fulfilable.
    // Never re-reserve expired stock or initiate an automatic refund.
    const clearing=await this.ledger.accountInTransaction(tx,'PSP_CLEARING',p.currency);
    const escrow=await this.ledger.accountInTransaction(tx,'CUSTOMER_ESCROW',p.currency,p.checkoutId);
    const journal=await this.ledger.postInTransaction(tx,{currency:p.currency,sourceType:'PAYMENT_CAPTURE',sourceId:p.id,memo:'Verified payment capture',entries:[{accountId:clearing.id,side:'DEBIT',amount:p.amount},{accountId:escrow.id,side:'CREDIT',amount:p.amount}]});
    if(eligible){
     for(const h of [...c.holds].sort((a,b)=>a.reservation.productId.localeCompare(b.reservation.productId)))await this.inventory.settleInTransaction(tx,h.reservation.reference,'CONSUME');
    }
    disposition=eligible?'CAPTURED':'CAPTURED_REVIEW';
    saved=await tx.paymentIntent.update({where:{id},data:{state:disposition,providerReference:ref!,journalId:journal.id,capturedAt:now}});
    if(eligible)await tx.checkout.update({where:{id:p.checkoutId},data:{status:'PAYMENT_CAPTURED'}});
   }else{
    const mismatch=result.paymentId!==id||!!duplicate||!!(ref&&p.providerReference&&ref!==p.providerReference)||((result.state==='SUCCESS'||result.state==='FAILED')&&!exact);
    disposition=mismatch?'MISMATCH':result.state==='SUCCESS'?'MISMATCH':result.state;
    if(p.state!=='FAILED'){
     const state=disposition==='FAILED'?'FAILED':disposition==='PENDING'?'PENDING':'UNKNOWN';
     saved=await tx.paymentIntent.update({where:{id},data:{state,providerReference:p.providerReference??(!mismatch&&ref?ref:null)}});
    }
   }
   await tx.paymentObservation.create({data:{paymentId:id,source,eventId,eventHash,providerState:result.state,providerReference:ref,observedCurrency:typeof result.currency==='string'&&result.currency.length<=8?result.currency:null,observedAmount:amount,disposition}});
   await tx.accessAudit.create({data:{actorId:i?.userId??'SYSTEM',targetId:id,action:'PAYMENT_'+disposition,details:{source,eventId,checkoutId:p.checkoutId}}});
   if(disposition==='CAPTURED')await this.escrow.allocateInTransaction(tx,p.checkoutId);
   return {...view(saved,admin),replayed:false};
  });
 }
}
