import { BadRequestException,ConflictException,ForbiddenException,Inject,Injectable,NotFoundException,ServiceUnavailableException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type Disbursement,type WithdrawalRule } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import type { LedgerLine,AccountKind,SourceType,Side } from '../ledger/ledger.policy';
import { FinancialPinService } from '../auth/financial-pin.service';
import { AUTH_CONFIG,type AuthConfig } from '../auth/auth.config';
import { digest } from '../auth/auth.crypto';
import { AuthRateLimit } from '../auth/rate-limit.service';
import type { AuthRequest } from '../auth/auth.guard';
import { destinationEligible } from '../payouts/payout.policy';
import { observedAmount,validProviderRef,verifiedMatch,type ProviderResult } from '../payments/payment.policy';
import { can,type Permission } from '../roles/permissions';
import { DisbursementProvider,type DisbursementRequest } from './disbursement.provider';
import { terminal,utcDay,withdrawalAmounts,withdrawalTermsValid } from './disbursement.policy';
import type { DisbursementQuery,RefundDto,WithdrawalDto,WithdrawalQuoteDto,WithdrawalRuleDto } from './disbursement.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
const view=(d:Disbursement,admin=false)=>({id:d.id,kind:d.kind,currency:d.currency,gross:d.gross.toString(),fee:d.fee.toString(),net:d.net.toString(),state:d.state,createdAt:d.createdAt,settledAt:d.settledAt,paymentId:d.paymentId,
 ...(admin?{ownerId:d.ownerId,destinationId:d.destinationId,ruleId:d.ruleId,provider:d.provider,providerReference:d.providerReference,reserveJournalId:d.reserveJournalId,finalJournalId:d.finalJournalId,requestedBy:d.requestedBy,reason:d.reason,dispatchedBy:d.dispatchedBy}:{} )});
const ruleView=(r:WithdrawalRule)=>({...r,fixedFee:r.fixedFee.toString(),minimum:r.minimum.toString(),maximum:r.maximum.toString(),dailyLimit:r.dailyLimit.toString()});
@Injectable()
export class DisbursementService{
 constructor(private readonly db:PrismaService,private readonly ledger:LedgerService,private readonly pin:FinancialPinService,private readonly provider:DisbursementProvider,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly rate:AuthRateLimit){}
 private enabled(){if(!this.provider.enabled)throw new ServiceUnavailableException('Décaissements désactivés');}
 private async principal(tx:Tx,i:Identity,role:string,permission?:Permission){
  if(i.role!==role)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==role||s.user.phone!==i.phone)throw new UnauthorizedException();
  if(role==='ADMIN'&&(!s.mfaVerifiedAt||!permission||!can(s.user,permission)))throw new ForbiddenException();
 }
 private async locked<T>(fn:(tx:Tx)=>Promise<T>){return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);return fn(tx);},{timeout:20000});}
 private async audit(tx:Tx,actorId:string,targetId:string,action:string){await tx.accessAudit.create({data:{actorId,targetId,action,details:{}}});}
 private hashDestination(d:{id:string;phone:string;holderName:string;operatorCode:string;profileRevision:number}){return digest(this.cfg.pepper,'disbursement-destination',JSON.stringify([d.id,d.phone,d.holderName,d.operatorCode,d.profileRevision]));}
 private async destination(tx:Tx,ownerId:string,id:string){
  const [d,p,u,pin]=await Promise.all([tx.payoutDestination.findUnique({where:{id},include:{operator:true}}),tx.partnerProfile.findUnique({where:{userId_role:{userId:ownerId,role:'FARMER'}}}),tx.user.findUnique({where:{id:ownerId}}),tx.financialPin.findUnique({where:{userId:ownerId}})]);
  const now=new Date();
  if(!d||!p||!u?.active||u.role!=='FARMER'||!u.passwordHash||!pin||(pin.protectedUntil&&pin.protectedUntil>now)||(pin.lockedUntil&&pin.lockedUntil>now)||!destinationEligible(d,ownerId,p.revision,now)||!await tx.kycRequest.findFirst({where:{userId:ownerId,role:'FARMER',revision:p.revision,status:'APPROVED',policyVersion:2}}))throw new ForbiddenException('Destination de retrait non éligible');
  return d;
 }
 private async quoteTerms(tx:Tx,ownerId:string,d:WithdrawalQuoteDto){
  if(!['USD','CDF'].includes(d.currency))throw new BadRequestException('Devise invalide');
  const gross=observedAmount(d.amountMinor);if(gross===null)throw new BadRequestException('Montant invalide');
  const dest=await this.destination(tx,ownerId,d.destinationId);
  const rule=await tx.withdrawalRule.findFirst({where:{currency:d.currency,current:true}});
  if(!rule)throw new ConflictException('Frais et limites non configurés');
  const used=(await tx.disbursement.aggregate({where:{kind:'WITHDRAWAL',ownerId,currency:d.currency,createdAt:{gte:utcDay(new Date())}},_sum:{gross:true}}))._sum.gross??0n;
  let amounts;try{amounts=withdrawalAmounts(gross,rule,used);}catch{throw new ConflictException('Montant ou limite journalière dépassée');}
  const balance=await tx.ledgerAccount.findUnique({where:{kind_currency_scopeKey:{kind:'FARMER_AVAILABLE',currency:d.currency,scopeKey:ownerId}}});
  const available=balance?BigInt(balance.creditTotal.toFixed(0))-BigInt(balance.debitTotal.toFixed(0)):0n;
  if(gross>available)throw new ConflictException('Solde disponible insuffisant');
  return {dest,rule,...amounts};
 }
 async quote(i:Identity,d:WithdrawalQuoteDto){await this.rate.check('withdrawal-quote',i.userId,30,60);return this.locked(async tx=>{
  await this.principal(tx,i,'FARMER');const q=await this.quoteTerms(tx,i.userId,d);
  return {ruleId:q.rule.id,currency:d.currency,gross:q.gross.toString(),fee:q.fee.toString(),net:q.net.toString(),destinationId:q.dest.id,providerEnabled:this.provider.enabled};
 });}
 async saveRule(i:Identity,d:WithdrawalRuleDto){return this.locked(async tx=>{
  await this.principal(tx,i,'ADMIN','withdrawal.rules.manage');
  if(!['USD','CDF'].includes(d.currency)||![d.fixedFee,d.minimum,d.maximum,d.dailyLimit].every(v=>/^(0|[1-9][0-9]{0,15})$/.test(v)))throw new BadRequestException('Règle invalide');
  const terms={fixedFee:BigInt(d.fixedFee),minimum:BigInt(d.minimum),maximum:BigInt(d.maximum),dailyLimit:BigInt(d.dailyLimit)};
  if(!withdrawalTermsValid(terms))throw new BadRequestException('Limites invalides');
  const old=await tx.withdrawalRule.findFirst({where:{currency:d.currency,current:true}});
  if(old&&old.fixedFee===terms.fixedFee&&old.minimum===terms.minimum&&old.maximum===terms.maximum&&old.dailyLimit===terms.dailyLimit)return ruleView(old);
  if(old)await tx.withdrawalRule.update({where:{id:old.id},data:{current:false,retiredAt:new Date()}});
  const r=await tx.withdrawalRule.create({data:{currency:d.currency,...terms,createdBy:i.userId}});
  await this.audit(tx,i.userId,r.id,'WITHDRAWAL_RULE_VERSIONED');return ruleView(r);
 });}
 async retireRule(i:Identity,id:string){return this.locked(async tx=>{await this.principal(tx,i,'ADMIN','withdrawal.rules.manage');const r=await tx.withdrawalRule.findUnique({where:{id}});if(!r)throw new NotFoundException();if(r.current){await tx.withdrawalRule.update({where:{id},data:{current:false,retiredAt:new Date()}});await this.audit(tx,i.userId,id,'WITHDRAWAL_RULE_RETIRED');}return {id,current:false};});}
 async rules(i:Identity){return this.db.$transaction(async tx=>{await this.principal(tx,i,'ADMIN','disbursements.read');return (await tx.withdrawalRule.findMany({orderBy:{createdAt:'desc'},take:100})).map(ruleView);});}
 private async line(tx:Tx,lines:LedgerLine[],currency:string,kind:AccountKind,scope:string,side:Side,amount:bigint){
  if(amount===0n)return;const a=await this.ledger.accountInTransaction(tx,kind,currency,scope);lines.push({accountId:a.id,side,amount});
 }
 private async reserve(tx:Tx,id:string,currency:string,gross:bigint,scope:string,refund:boolean){
  const entries:LedgerLine[]=[];
  await this.line(tx,entries,currency,refund?'CUSTOMER_ESCROW':'FARMER_AVAILABLE',scope,'DEBIT',gross);
  await this.line(tx,entries,currency,refund?'CUSTOMER_REFUND_PENDING':'FARMER_PAYOUT_PENDING',scope,'CREDIT',gross);
  return this.ledger.postInTransaction(tx,{currency,sourceType:refund?'REFUND_RESERVE':'FARMER_PAYOUT_RESERVE',sourceId:id,memo:refund?'Reserve late capture refund':'Reserve farmer withdrawal',entries});
 }
 async withdraw(i:Identity,d:WithdrawalDto){
  this.enabled();await this.rate.check('withdrawal-request',i.userId,10,300);
  return this.locked(async tx=>{
   await this.principal(tx,i,'FARMER');
   const old=await tx.disbursement.findUnique({where:{id:d.requestId}});
   if(old){if(old.ownerId!==i.userId||old.kind!=='WITHDRAWAL'||old.currency!==d.currency||old.gross.toString()!==d.amountMinor||old.ruleId!==d.ruleId||old.fee.toString()!==d.expectedFee||old.destinationId!==d.destinationId)throw new ConflictException('Référence déjà utilisée');return {...view(old),replayed:true};}
   const q=await this.quoteTerms(tx,i.userId,d);
   if(q.rule.id!==d.ruleId||q.fee.toString()!==d.expectedFee)throw new ConflictException('Tarif modifié : obtenir un nouveau devis');
   await this.pin.consumeInTransaction(tx,i,d.authorization,{intentId:d.requestId,destinationId:d.destinationId,amountMinor:q.gross,currency:d.currency});
   const j=await this.reserve(tx,d.requestId,d.currency,q.gross,i.userId,false);
   const saved=await tx.disbursement.create({data:{id:d.requestId,kind:'WITHDRAWAL',ownerId:i.userId,destinationId:q.dest.id,destinationHash:this.hashDestination(q.dest),ruleId:q.rule.id,currency:d.currency,gross:q.gross,fee:q.fee,net:q.net,provider:this.provider.name,state:'RESERVED',reserveJournalId:j.id,requestedBy:i.userId}});
   await this.audit(tx,i.userId,saved.id,'WITHDRAWAL_RESERVED');return {...view(saved),replayed:false};
  });
 }
 async refund(i:Identity,paymentId:string,d:RefundDto){
  this.enabled();await this.rate.check('refund-request',i.userId,20,300);
  return this.locked(async tx=>{
   await this.principal(tx,i,'ADMIN','disbursements.manage');
   const reason=d.reason.trim();if(reason.length<5||reason.length>500)throw new BadRequestException('Motif invalide');
   const old=await tx.disbursement.findUnique({where:{id:d.requestId}});
   if(old){if(old.kind!=='REFUND'||old.paymentId!==paymentId||old.requestedBy!==i.userId||old.reason!==reason)throw new ConflictException('Référence déjà utilisée');return {...view(old,true),replayed:true};}
   const p=await tx.paymentIntent.findUnique({where:{id:paymentId},include:{checkout:true,refund:true,escrows:true}});
   if(!p)throw new NotFoundException();
   if(p.refund||p.state!=='CAPTURED_REVIEW'||!p.journalId||!p.providerReference||p.provider!==this.provider.name||p.escrows.length||!['CANCELLED','EXPIRED'].includes(p.checkout.status))throw new ConflictException('Capture tardive non remboursable par ce circuit');
   const j=await this.reserve(tx,d.requestId,p.currency,p.amount,p.checkoutId,true);
   const saved=await tx.disbursement.create({data:{id:d.requestId,kind:'REFUND',ownerId:p.checkout.customerId,paymentId:p.id,currency:p.currency,gross:p.amount,fee:0n,net:p.amount,provider:p.provider,state:'RESERVED',reserveJournalId:j.id,requestedBy:i.userId,reason}});
   await this.audit(tx,i.userId,saved.id,'REFUND_RESERVED');return {...view(saved,true),replayed:false};
  });
 }
 async dispatch(i:Identity,id:string){
  this.enabled();await this.rate.check('disbursement-dispatch',i.userId,20,60);
  const prepared=await this.locked(async tx=>{
   await this.principal(tx,i,'ADMIN','disbursements.dispatch');
   const d=await tx.disbursement.findUnique({where:{id},include:{payment:true}});if(!d)throw new NotFoundException();
   if(d.state!=='RESERVED')return {d,input:null};
   if(d.provider!==this.provider.name)throw new ConflictException('Prestataire historique indisponible');
   let input:DisbursementRequest;
   if(d.kind==='REFUND'){
    if(d.requestedBy===i.userId)throw new ForbiddenException('Second administrateur requis');
    if(!d.payment?.providerReference)throw new ConflictException('Référence originale manquante');
    input={id,currency:d.currency,amount:d.net.toString(),kind:'REFUND',originalPaymentReference:d.payment.providerReference};
   }else{
    const dest=await this.destination(tx,d.ownerId,d.destinationId!);
    if(this.hashDestination(dest)!==d.destinationHash)throw new ConflictException('Destination modifiée : annuler la réservation');
    input={id,currency:d.currency,amount:d.net.toString(),kind:'WITHDRAWAL',operatorCode:dest.operatorCode,phone:dest.phone};
   }
   const saved=await tx.disbursement.update({where:{id},data:{state:'INITIATING',dispatchedBy:i.userId,dispatchedAt:new Date()}});
   await this.audit(tx,i.userId,id,'DISBURSEMENT_DISPATCHED');return {d:saved,input};
  });
  if(!prepared.input)return {...view(prepared.d,true),replayed:true};
  let ref:string|null=null;try{const r=await this.provider.start(prepared.input);if(validProviderRef(r.providerReference))ref=r.providerReference;}catch{/* ambiguous, no automatic retry */}
  return this.locked(async tx=>{
   const d=await tx.disbursement.findUniqueOrThrow({where:{id}});if(d.state!=='INITIATING')return view(d,true);
   const duplicate=ref?await tx.disbursement.findFirst({where:{provider:d.provider,providerReference:ref,id:{not:id}}}):null;
   const saved=await tx.disbursement.update({where:{id},data:{state:ref&&!duplicate?'PENDING':'UNKNOWN',providerReference:ref&&!duplicate?ref:null}});
   await this.audit(tx,i.userId,id,'DISBURSEMENT_'+saved.state);return view(saved,true);
  });
 }
 private async finalJournal(tx:Tx,d:Disbursement,state:'SUCCEEDED'|'FAILED'|'CANCELLED'){
  const refund=d.kind==='REFUND',scope=refund?(await tx.paymentIntent.findUniqueOrThrow({where:{id:d.paymentId!},select:{checkoutId:true}})).checkoutId:d.ownerId;
  const entries:LedgerLine[]=[];
  await this.line(tx,entries,d.currency,refund?'CUSTOMER_REFUND_PENDING':'FARMER_PAYOUT_PENDING',scope,'DEBIT',d.gross);
  let sourceType:SourceType;
  if(state==='SUCCEEDED'){
   sourceType=refund?'REFUND':'FARMER_PAYOUT_SETTLE';
   await this.line(tx,entries,d.currency,'PSP_CLEARING','PLATFORM','CREDIT',d.net);
   await this.line(tx,entries,d.currency,'PAYOUT_FEE_REVENUE','PLATFORM','CREDIT',d.fee);
  }else{
   sourceType=refund?'REFUND_RESTORE':'FARMER_PAYOUT_RESTORE';
   await this.line(tx,entries,d.currency,refund?'CUSTOMER_ESCROW':'FARMER_AVAILABLE',scope,'CREDIT',d.gross);
  }
  return this.ledger.postInTransaction(tx,{currency:d.currency,sourceType,sourceId:d.id,memo:state==='SUCCEEDED'?'Verified disbursement settlement':'Restore unsent or failed disbursement',entries});
 }
 async cancel(i:Identity,id:string,admin=false){return this.locked(async tx=>{
  await this.principal(tx,i,admin?'ADMIN':'FARMER',admin?'disbursements.manage':undefined);
  const d=await tx.disbursement.findFirst({where:{id,...(admin?{}:{ownerId:i.userId,kind:'WITHDRAWAL'})}});if(!d)throw new NotFoundException();
  if(d.state==='CANCELLED')return view(d,admin);
  if(d.state!=='RESERVED')throw new ConflictException('Décaissement déjà transmis : vérifier le statut');
  const j=await this.finalJournal(tx,d,'CANCELLED');
  const saved=await tx.disbursement.update({where:{id},data:{state:'CANCELLED',finalJournalId:j.id,settledAt:new Date()}});
  await this.audit(tx,i.userId,id,'DISBURSEMENT_CANCELLED');return view(saved,admin);
 });}
 async refresh(i:Identity,id:string){
  this.enabled();await this.rate.check('disbursement-refresh',i.userId,30,60);
  return this.refreshInternal(id,i);
 }
 async poll(id:string){
  if(!this.provider.enabled)return null;
  const d=await this.db.disbursement.findUnique({where:{id}});
  if(!d||d.provider!==this.provider.name||!['INITIATING','PENDING','UNKNOWN','FAILED'].includes(d.state)||!d.dispatchedAt||Date.now()-d.dispatchedAt.getTime()<120000)return null;
  return this.refreshInternal(id);
 }
 private async refreshInternal(id:string,i?:Identity){
  const p=await this.db.$transaction(async tx=>{if(i)await this.principal(tx,i,'ADMIN','disbursements.dispatch');const d=await tx.disbursement.findUnique({where:{id}});if(!d)throw new NotFoundException();return d;});
  if(['RESERVED','CANCELLED'].includes(p.state))throw new ConflictException('Décaissement non transmis');
  // Avoid a status check racing the outbound start call. Real adapters must
  // finish or time out well within this recovery grace period.
  if(p.state==='INITIATING'&&(!p.dispatchedAt||Date.now()-p.dispatchedAt.getTime()<120000))throw new ConflictException('Transmission en cours : attendre la fin de la fenêtre de récupération');
  if(p.provider!==this.provider.name)throw new ConflictException('Prestataire historique indisponible');
  let result:ProviderResult;try{result=await this.provider.check(id,p.providerReference);if(!result||!['PENDING','FAILED','SUCCESS','UNKNOWN'].includes(result.state)||typeof result.paymentId!=='string')throw new Error();}catch{result={state:'UNKNOWN',paymentId:id};}
  return this.locked(async tx=>{
   if(i)await this.principal(tx,i,'ADMIN','disbursements.dispatch');
   const d=await tx.disbursement.findUniqueOrThrow({where:{id}});
   const ref=validProviderRef(result.providerReference)?result.providerReference:null,amount=observedAmount(result.amount);
   const duplicate=ref?await tx.disbursement.findFirst({where:{provider:d.provider,providerReference:ref,id:{not:id}}}):null;
   const exact=verifiedMatch({id:d.id,currency:d.currency,amount:d.net,providerReference:d.providerReference},result)&&!duplicate;
   let saved=d,disposition:string;
   if(terminal(d.state))disposition=exact&&((d.state==='FAILED'&&result.state==='SUCCESS')||(d.state==='SUCCEEDED'&&result.state==='FAILED'))?'CONTRADICTION':'TERMINAL_IGNORED';
   else if(exact&&['SUCCESS','FAILED'].includes(result.state)){
    const state=result.state==='SUCCESS'?'SUCCEEDED':'FAILED';
    const j=await this.finalJournal(tx,d,state);
    saved=await tx.disbursement.update({where:{id},data:{state,providerReference:ref!,finalJournalId:j.id,settledAt:new Date()}});
    disposition=state;
   }else{
    const mismatch=result.paymentId!==id||!!duplicate||!!(ref&&d.providerReference&&ref!==d.providerReference)||['SUCCESS','FAILED'].includes(result.state);
    disposition=mismatch?'MISMATCH':result.state==='PENDING'?'PENDING':'UNKNOWN';
    saved=await tx.disbursement.update({where:{id},data:{state:disposition==='PENDING'?'PENDING':'UNKNOWN',providerReference:d.providerReference??(!mismatch&&ref?ref:null)}});
   }
   await tx.disbursementObservation.create({data:{disbursementId:id,providerState:result.state,providerReference:ref,observedCurrency:typeof result.currency==='string'&&result.currency.length<=8?result.currency:null,observedAmount:amount,disposition,actorId:i?.userId??'SYSTEM'}});
   await this.audit(tx,i?.userId??'SYSTEM',id,'DISBURSEMENT_'+disposition);return {...view(saved,true),disposition};
  });
 }
 async list(i:Identity,q:DisbursementQuery,role:'ADMIN'|'FARMER'|'CUSTOMER'){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,role,role==='ADMIN'?'disbursements.read':undefined);
   const where={currency:q.currency,state:q.state,...(role==='ADMIN'?{kind:q.kind}:{ownerId:i.userId,kind:role==='FARMER'?'WITHDRAWAL':'REFUND'})};
   const [items,total]=await Promise.all([tx.disbursement.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.disbursement.count({where})]);
   return {items:items.map(d=>view(d,role==='ADMIN')),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async detail(i:Identity,id:string,role:'ADMIN'|'FARMER'|'CUSTOMER'){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,role,role==='ADMIN'?'disbursements.read':undefined);
   const d=await tx.disbursement.findFirst({where:{id,...(role==='ADMIN'?{}:{ownerId:i.userId,kind:role==='FARMER'?'WITHDRAWAL':'REFUND'})}});if(!d)throw new NotFoundException();return view(d,role==='ADMIN');
  });
 }
 async history(i:Identity,id:string,q:DisbursementQuery){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,'ADMIN','disbursements.read');if(!await tx.disbursement.findUnique({where:{id}}))throw new NotFoundException();
   const where={disbursementId:id};const [rows,total]=await Promise.all([tx.disbursementObservation.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.disbursementObservation.count({where})]);
   return {items:rows.map(r=>({...r,observedAmount:r.observedAmount?.toString()??null})),total,page:q.page,limit:q.limit};
  });
 }
}
