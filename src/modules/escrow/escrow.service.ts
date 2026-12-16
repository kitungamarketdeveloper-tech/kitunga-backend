import { ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type OrderEscrow } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import type { AccountKind,LedgerLine,Side } from '../ledger/ledger.policy';
import { can } from '../roles/permissions';
import type { AuthRequest } from '../auth/auth.guard';
import { allocationPlan } from './escrow.policy';
import type { EscrowQuery } from './escrow.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
type Scope='CUSTOMER'|'FARMER'|'ADMIN';
const view=(e:OrderEscrow,scope:Scope)=>({orderId:e.orderId,currency:e.currency,gross:e.gross.toString(),deliveryFee:e.deliveryFee.toString(),state:e.state,allocatedAt:e.allocatedAt,settledAt:e.settledAt,
 ...(scope!=='CUSTOMER'?{commission:e.commission.toString(),net:e.net.toString()}:{}),...(scope==='ADMIN'?{paymentId:e.paymentId,missionId:e.missionId,allocationJournalId:e.allocationJournalId,releaseJournalId:e.releaseJournalId,disputeJournalId:e.disputeJournalId}:{})});
@Injectable()
export class EscrowService{
 constructor(private readonly db:PrismaService,private readonly ledger:LedgerService){}
 private async line(tx:Tx,entries:LedgerLine[],kind:AccountKind,currency:string,scope:string,side:Side,amount:bigint){
  if(amount===0n)return;
  const a=await this.ledger.accountInTransaction(tx,kind,currency,scope);entries.push({accountId:a.id,side,amount});
 }
 async allocateInTransaction(tx:Tx,checkoutId:string){
  await this.ledger.lockInTransaction(tx);
  const c=await tx.checkout.findUnique({where:{id:checkoutId},include:{payment:true,deliveryQuote:true,holds:{include:{reservation:true}},orders:{include:{commission:true,escrow:true},orderBy:{id:'asc'}}}});
  if(!c)throw new NotFoundException();
  if(['PAID_ESCROW','COMPLETED'].includes(c.status)&&c.orders.length&&c.orders.every(o=>o.escrow))return {checkoutId,status:c.status,replayed:true};
  if(c.status!=='PAYMENT_CAPTURED'||c.payment?.state!=='CAPTURED'||!c.payment.journalId||c.payment.amount!==c.totalAmount||c.payment.currency!==c.currency||!c.deliveryQuote||c.deliveryFee===null||c.totalAmount===null||!c.holds.length||c.holds.some(h=>h.reservation.status!=='CONSUMED')||c.orders.some(o=>o.escrow))throw new ConflictException('Capture ou réservations non conformes');
  let plan;try{plan=allocationPlan(c.orders,c.deliveryQuote.legs,c.subtotal,c.deliveryFee,c.totalAmount,c.currency,c.segment);}catch{throw new ConflictException('Allocation du séquestre incohérente');}
  for(const p of plan){
   const o=c.orders.find(x=>x.id===p.orderId)!;
   const entries:LedgerLine[]=[];
   await this.line(tx,entries,'CUSTOMER_ESCROW',c.currency,c.id,'DEBIT',p.net);
   await this.line(tx,entries,'FARMER_ESCROW',c.currency,o.farmerId,'CREDIT',p.net);
   const journal=entries.length?await this.ledger.postInTransaction(tx,{currency:c.currency,sourceType:'ESCROW_ALLOCATE',sourceId:o.id,memo:'Allocate net farmer escrow',entries}):null;
   await tx.orderEscrow.create({data:{...p,paymentId:c.payment.id,currency:c.currency,allocationJournalId:journal?.id??null}});
  }
  await tx.checkout.update({where:{id:checkoutId},data:{status:'PAID_ESCROW'}});
  await tx.accessAudit.create({data:{actorId:'SYSTEM',targetId:checkoutId,action:'ESCROW_ALLOCATED',details:{paymentId:c.payment.id,orderCount:plan.length}}});
  return {checkoutId,status:'PAID_ESCROW',replayed:false};
 }
 private async missionEscrow(tx:Tx,id:string){
  const m=await tx.riderMission.findUnique({where:{id},include:{deliveryProof:true,incidents:{where:{resolvedAt:null}},order:{include:{escrow:true,checkout:{select:{status:true}}}}}});
  if(!m||!m.order.escrow)throw new ConflictException('Séquestre de mission introuvable');
  return {m,e:m.order.escrow};
 }
 async releaseInTransaction(tx:Tx,missionId:string){
  await this.ledger.lockInTransaction(tx);
  const {m,e}=await this.missionEscrow(tx,missionId);
  if(e.state==='RELEASED'&&e.missionId===missionId)return view(e,'ADMIN');
  if(await tx.disputeCase.count({where:{orderId:e.orderId,status:'OPEN'}}))throw new ConflictException('Litige ouvert : libération suspendue');
  if(e.state!=='HELD'||m.status!=='DELIVERED'||!m.deliveryProof||m.incidents.length||m.order.checkout.status!=='PAID_ESCROW')throw new ConflictException('Preuve de livraison ou séquestre non valide');
  const c=e.currency,f=m.order.farmerId,checkout=m.order.checkoutId,entries:LedgerLine[]=[];
  await this.line(tx,entries,'FARMER_ESCROW',c,f,'DEBIT',e.net);
  await this.line(tx,entries,'CUSTOMER_ESCROW',c,checkout,'DEBIT',e.commission+e.deliveryFee);
  await this.line(tx,entries,'FARMER_AVAILABLE',c,f,'CREDIT',e.net);
  await this.line(tx,entries,'PLATFORM_COMMISSION_REVENUE',c,'PLATFORM','CREDIT',e.commission);
  await this.line(tx,entries,'DELIVERY_REVENUE',c,'PLATFORM','CREDIT',e.deliveryFee);
  const j=await this.ledger.postInTransaction(tx,{currency:c,sourceType:'ESCROW_RELEASE',sourceId:e.orderId,memo:'Release escrow after verified delivery',entries});
  const saved=await tx.orderEscrow.update({where:{orderId:e.orderId},data:{state:'RELEASED',missionId,releaseJournalId:j.id,settledAt:m.deliveryProof.verifiedAt}});
  const remaining=await tx.orderEscrow.count({where:{paymentId:e.paymentId,state:{not:'RELEASED'}}});
  if(!remaining)await tx.checkout.update({where:{id:checkout},data:{status:'COMPLETED',closedAt:m.deliveryProof.verifiedAt}});
  await tx.accessAudit.create({data:{actorId:'SYSTEM',targetId:e.orderId,action:'ESCROW_RELEASED',details:{missionId,journalId:j.id,net:e.net.toString(),commission:e.commission.toString(),deliveryFee:e.deliveryFee.toString()}}});
  return view(saved,'ADMIN');
 }
 async holdOtpLockInTransaction(tx:Tx,missionId:string){
  await this.ledger.lockInTransaction(tx);
  const {m,e}=await this.missionEscrow(tx,missionId);
  if(e.state==='DISPUTED'&&e.missionId===missionId)return view(e,'ADMIN');
  if(e.state!=='HELD'||m.status!=='AWAITING_OTP'||!m.incidents.some(x=>x.kind==='OTP_LOCKED')||m.order.checkout.status!=='PAID_ESCROW')throw new ConflictException('Blocage de séquestre non valide');
  const entries:LedgerLine[]=[];
  await this.line(tx,entries,'FARMER_ESCROW',e.currency,m.order.farmerId,'DEBIT',e.net);
  await this.line(tx,entries,'FARMER_DISPUTED',e.currency,m.order.farmerId,'CREDIT',e.net);
  const j=entries.length?await this.ledger.postInTransaction(tx,{currency:e.currency,sourceType:'DISPUTE_HOLD',sourceId:e.orderId,memo:'Hold escrow after OTP lock',entries}):null;
  const saved=await tx.orderEscrow.update({where:{orderId:e.orderId},data:{state:'DISPUTED',missionId,disputeJournalId:j?.id??null,settledAt:new Date()}});
  await tx.accessAudit.create({data:{actorId:'SYSTEM',targetId:e.orderId,action:'ESCROW_DISPUTED',details:{missionId,journalId:j?.id??null}}});
  return view(saved,'ADMIN');
 }
 private async principal(tx:Tx,i:Identity,scope:Scope,recover=false){
  if(i.role!==scope)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==scope)throw new UnauthorizedException();
  if(scope==='ADMIN'&&(!s.mfaVerifiedAt||!can(s.user,recover?'escrow.recover':'escrow.read')))throw new ForbiddenException();
 }
 async recover(i:Identity,checkoutId:string){
  return this.db.$transaction(async tx=>{
   await this.ledger.lockInTransaction(tx);
   await this.principal(tx,i,'ADMIN',true);
   const result=await this.allocateInTransaction(tx,checkoutId);
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:checkoutId,action:'ESCROW_RECOVERY_REQUESTED',details:{replayed:result.replayed}}});
   return result;
  },{timeout:20000});
 }
 async order(i:Identity,id:string,scope:Scope){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,scope);
   const o=await tx.farmerOrder.findFirst({where:{id,...(scope==='CUSTOMER'?{checkout:{customerId:i.userId}}:scope==='FARMER'?{farmerId:i.userId}:{})},include:{escrow:true}});
   if(!o)throw new NotFoundException();
   return {orderId:id,reference:o.reference,escrow:o.escrow?view(o.escrow,scope):null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async list(i:Identity,q:EscrowQuery){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,'ADMIN');
   const where={currency:q.currency,state:q.state,paymentId:q.paymentId};
   const [items,total]=await Promise.all([tx.orderEscrow.findMany({where,orderBy:[{allocatedAt:'desc'},{orderId:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.orderEscrow.count({where})]);
   return {items:items.map(e=>view(e,'ADMIN')),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
