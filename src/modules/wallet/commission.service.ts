import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type CommissionRule,type OrderCommission } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { LedgerService } from '../ledger/ledger.service';
import { can } from '../roles/permissions';
import { calculateCommission,validCommission } from './wallet.policy';
import type { CommissionRuleDto,CommissionRuleQuery } from './wallet.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
const ruleView=(r:CommissionRule)=>({...r,fixedFee:r.fixedFee.toString()});
const snapshotView=(r:OrderCommission)=>({...r,gross:r.gross.toString(),fixedFee:r.fixedFee.toString(),commission:r.commission.toString(),net:r.net.toString()});
@Injectable()
export class CommissionService{
 constructor(private readonly db:PrismaService,private readonly ledger:LedgerService){}
 private async principal(tx:Tx,i:Identity,admin:boolean,write=false){
  if(i.role!==(admin?'ADMIN':'FARMER'))throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==i.role)throw new UnauthorizedException();
  if(admin&&(!s.mfaVerifiedAt||!can(s.user,write?'commissions.manage':'commissions.read')))throw new ForbiddenException();
 }
 private write<T>(i:Identity,fn:(tx:Tx)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await this.ledger.lockInTransaction(tx);
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   await this.principal(tx,i,true,true);return fn(tx);
  });
 }
 save(i:Identity,d:CommissionRuleDto){return this.write(i,async tx=>{
  if(!['B2C','B2B'].includes(d.segment)||!['USD','CDF'].includes(d.currency)||!/^(0|[1-9][0-9]{0,15})$/.test(d.fixedFee))throw new BadRequestException('Paramètres de commission invalides');
  const terms={fixedFee:BigInt(d.fixedFee),rateBps:d.rateBps};
  if(!validCommission(terms))throw new BadRequestException('Commission invalide');
  const key={segment:d.segment,currency:d.currency},old=await tx.commissionRule.findFirst({where:{...key,current:true}});
  if(old&&old.fixedFee===terms.fixedFee&&old.rateBps===terms.rateBps)return ruleView(old);
  if(old)await tx.commissionRule.update({where:{id:old.id},data:{current:false,retiredAt:new Date()}});
  const saved=await tx.commissionRule.create({data:{...key,...terms,createdBy:i.userId}});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:saved.id,action:'COMMISSION_RULE_VERSIONED',details:{previousId:old?.id??null,...key,fixedFee:d.fixedFee,rateBps:d.rateBps}}});
  return ruleView(saved);
 });}
 retire(i:Identity,id:string){return this.write(i,async tx=>{
  const r=await tx.commissionRule.findUnique({where:{id}});if(!r)throw new NotFoundException();
  if(r.current){await tx.commissionRule.update({where:{id},data:{current:false,retiredAt:new Date()}});await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'COMMISSION_RULE_RETIRED',details:{}}});}
  return {id,current:false};
 });}
 rules(i:Identity,q:CommissionRuleQuery){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,true);
   const where={currency:q.currency,segment:q.segment};
   const [rows,total]=await Promise.all([tx.commissionRule.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.commissionRule.count({where})]);
   return {items:rows.map(ruleView),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 // Future payment initiation must call this in its own transaction BEFORE the
 // PSP is contacted. No public endpoint may freeze or alter commercial terms.
 async freezeForPaymentInTransaction(tx:Tx,checkoutId:string){
  await this.ledger.lockInTransaction(tx);
  const c=await tx.checkout.findUnique({where:{id:checkoutId},include:{deliveryQuote:true,orders:{include:{commission:true},orderBy:{id:'asc'}},holds:{include:{reservation:true}}}});
  if(!c)throw new NotFoundException();
  if(c.status!=='DELIVERY_QUOTED'||!c.deliveryQuote||c.expiresAt<=new Date()||!c.orders.length||!c.holds.length||c.holds.some(h=>h.reservation.status!=='ACTIVE'||h.reservation.expiresAt<=new Date()))throw new ConflictException('Checkout chiffré non payable');
  const saved=c.orders.flatMap(o=>o.commission?[o.commission]:[]);
  if(saved.length){
   if(saved.length!==c.orders.length)throw new ConflictException('Commissions incomplètes');
   return saved.map(snapshotView);
  }
  const r=await tx.commissionRule.findFirst({where:{currency:c.currency,segment:c.segment,current:true}});
  if(!r)throw new ConflictException('Commission non configurée');
  const data=c.orders.map(o=>{
   let amounts;try{amounts=calculateCommission(o.subtotal,r);}catch{throw new ConflictException('Commission supérieure au brut ou invalide');}
   return {orderId:o.id,ruleId:r.id,currency:c.currency,segment:c.segment,fixedFee:r.fixedFee,rateBps:r.rateBps,...amounts};
  });
  await tx.orderCommission.createMany({data});
  return (await tx.orderCommission.findMany({where:{orderId:{in:data.map(o=>o.orderId)}},orderBy:{orderId:'asc'}})).map(snapshotView);
 }
 order(i:Identity,id:string,admin=false){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,admin);
   const o=await tx.farmerOrder.findFirst({where:{id,...(admin?{}:{farmerId:i.userId})},include:{commission:true,checkout:{select:{currency:true,segment:true,status:true}}}});
   if(!o)throw new NotFoundException();
   return {orderId:o.id,reference:o.reference,currency:o.checkout.currency,segment:o.checkout.segment,paymentStatus:o.checkout.status,gross:o.subtotal.toString(),commission:o.commission?snapshotView(o.commission):null,settlementEnabled:false};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
