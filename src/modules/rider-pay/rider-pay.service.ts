import { Injectable,ForbiddenException,UnauthorizedException,ConflictException,BadRequestException,NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { can } from '../roles/permissions';
import type { AuthRequest } from '../auth/auth.guard';
type I=AuthRequest['identity'];type Tx=Prisma.TransactionClient;
const view=(x:{amount:bigint})=>({...x,amount:x.amount.toString()});
@Injectable()
export class RiderPayService{
 constructor(private db:PrismaService,private ledger:LedgerService){}
 private async auth(tx:Tx,i:I,write=false){
 const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
 if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==i.role)throw new UnauthorizedException();
 if(i.role==='ADMIN'){if(!s.mfaVerifiedAt||!can(s.user,write?'rider.pay.manage':'rider.pay.read'))throw new ForbiddenException();}
 else if(i.role!=='RIDER'||write)throw new ForbiddenException();
 }
 async save(i:I,currency:string,amount:string){
 if(!['USD','CDF'].includes(currency)||!/^[1-9][0-9]{0,15}$/.test(amount)||BigInt(amount)>9000000000000000n)throw new BadRequestException();
 return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i,true);
 const old=await tx.riderPayRule.findFirst({where:{currency,current:true}});if(old?.amount===BigInt(amount))return view(old);
 const now=new Date();if(old)await tx.riderPayRule.update({where:{id:old.id},data:{current:false,retiredAt:now}});
 const rule=await tx.riderPayRule.create({data:{currency,amount:BigInt(amount),createdAt:now,createdBy:i.userId}});
 await tx.accessAudit.create({data:{actorId:i.userId,targetId:rule.id,action:'RIDER_PAY_RULE_CREATED',details:{currency,amount}}});return view(rule);});
 }
 async accrue(i:I,id:string){
 return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i,true);
 const prior=await tx.riderEarning.findUnique({where:{missionId:id}});if(prior)return view(prior);
 const m=await tx.riderMission.findUnique({where:{id},include:{deliveryProof:true,escrow:true,incidents:{where:{resolvedAt:null}}}});
 if(!m)throw new NotFoundException();
 if(m.status!=='DELIVERED'||!m.deliveryProof||m.escrow?.state!=='RELEASED'||m.incidents.length)throw new ConflictException('Mission non éligible');
 const currency=m.escrow.currency;
 const rule=await tx.riderPayRule.findFirst({where:{currency,createdAt:{lte:m.assignedAt},OR:[{retiredAt:null},{retiredAt:{gt:m.assignedAt}}]},orderBy:{createdAt:'desc'}});
 if(!rule)throw new ConflictException('Aucun forfait applicable à la date d’affectation');
 const expense=await this.ledger.accountInTransaction(tx,'RIDER_EXPENSE',currency),payable=await this.ledger.accountInTransaction(tx,'RIDER_PAYABLE',currency,m.riderId);
 const j=await this.ledger.postInTransaction(tx,{currency,sourceType:'RIDER_ACCRUAL',sourceId:id,memo:'Verified rider mission earning',entries:[{accountId:expense.id,side:'DEBIT',amount:rule.amount},{accountId:payable.id,side:'CREDIT',amount:rule.amount}]});
 const earning=await tx.riderEarning.create({data:{missionId:id,riderId:m.riderId,ruleId:rule.id,currency,amount:rule.amount,journalId:j.id,earnedAt:m.deliveryProof.verifiedAt}});
 await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'RIDER_EARNING_ACCRUED',details:{currency,amount:rule.amount.toString()}}});return view(earning);});
 }
 async settle(i:I,d:{riderId:string;currency:string;missionIds:string[];requestId:string;reference:string;method:string;proofReference:string;paidAt:string}){
 const ids=[...new Set(d.missionIds)].sort(),paidAt=new Date(d.paidAt);
 if(ids.length!==d.missionIds.length||ids.length<1||ids.length>100||!['USD','CDF'].includes(d.currency)||!['BANK','CASH'].includes(d.method)||!Number.isFinite(+paidAt)||paidAt>new Date()||!d.reference.trim()||!d.proofReference.trim())throw new BadRequestException('Règlement invalide');
 return this.db.$transaction(async tx=>{
 await this.ledger.lockInTransaction(tx);await this.auth(tx,i,true);
 const admin=await tx.user.findUniqueOrThrow({where:{id:i.userId},include:{permissions:true}});
 if(!can(admin,'rider.pay.settle'))throw new ForbiddenException();
 const old=await tx.riderSettlement.findUnique({where:{requestId:d.requestId},include:{lines:true}});
 if(old){if(old.riderId!==d.riderId||old.currency!==d.currency||old.reference!==d.reference||old.method!==d.method||old.proofReference!==d.proofReference||+old.paidAt!==+paidAt||old.lines.map(l=>l.missionId).sort().join(',')!==ids.join(','))throw new ConflictException('Référence de requête déjà utilisée');return view(old);}
 if(await tx.riderSettlement.findUnique({where:{method_reference:{method:d.method,reference:d.reference}}}))throw new ConflictException('Justificatif déjà enregistré');
 const earnings=await tx.riderEarning.findMany({where:{missionId:{in:ids},riderId:d.riderId,currency:d.currency,earnedAt:{lte:paidAt}}});
 if(earnings.length!==ids.length||await tx.riderSettlementLine.count({where:{missionId:{in:ids}}})||await tx.missionIncident.count({where:{missionId:{in:ids},resolvedAt:null}}))throw new ConflictException('Gains non éligibles ou déjà réglés');
 const amount=earnings.reduce((n,e)=>n+e.amount,0n);if(amount>9000000000000000n)throw new BadRequestException('Montant trop élevé');
 const id=randomUUID(),payable=await this.ledger.accountInTransaction(tx,'RIDER_PAYABLE',d.currency,d.riderId),cash=await this.ledger.accountInTransaction(tx,'BANK_CASH',d.currency);
 const j=await this.ledger.postInTransaction(tx,{currency:d.currency,sourceType:'RIDER_SETTLEMENT',sourceId:id,memo:'Record externally verified rider settlement',entries:[{accountId:payable.id,side:'DEBIT',amount},{accountId:cash.id,side:'CREDIT',amount}]});
 const saved=await tx.riderSettlement.create({data:{id,riderId:d.riderId,currency:d.currency,amount,requestId:d.requestId,reference:d.reference,method:d.method,proofReference:d.proofReference,paidAt,recordedBy:i.userId,journalId:j.id,lines:{create:ids.map(missionId=>({missionId}))}},include:{lines:true}});
 await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'RIDER_SETTLEMENT_RECORDED',details:{amount:amount.toString(),currency:d.currency,missionCount:ids.length}}});return view(saved);
 });
 }
 async settlements(i:I,page:number,limit:number){return this.db.$transaction(async tx=>{await this.auth(tx,i);const where=i.role==='RIDER'?{riderId:i.userId}:{};const [rows,total]=await Promise.all([tx.riderSettlement.findMany({where,include:{lines:true},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit}),tx.riderSettlement.count({where})]);return {items:rows.map(x=>i.role==='RIDER'?{id:x.id,currency:x.currency,amount:x.amount.toString(),paidAt:x.paidAt,lines:x.lines}:view(x)),total,page,limit};},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 async rules(i:I){return this.db.$transaction(async tx=>{await this.auth(tx,i);if(i.role!=='ADMIN')throw new ForbiddenException();return (await tx.riderPayRule.findMany({orderBy:{createdAt:'desc'},take:100})).map(view);});}
 async list(i:I,page:number,limit:number){return this.db.$transaction(async tx=>{await this.auth(tx,i);const where=i.role==='RIDER'?{riderId:i.userId}:{};const [rows,total]=await Promise.all([tx.riderEarning.findMany({where,orderBy:[{earnedAt:'desc'},{missionId:'desc'}],skip:(page-1)*limit,take:limit}),tx.riderEarning.count({where})]);const paid=await tx.riderSettlementLine.findMany({where:{missionId:{in:rows.map(x=>x.missionId)}}});const byId=new Map(paid.map(x=>[x.missionId,x.settlementId]));return {items:rows.map(x=>({... (i.role==='RIDER'?{missionId:x.missionId,currency:x.currency,amount:x.amount.toString(),earnedAt:x.earnedAt}:view(x)),status:byId.has(x.missionId)?'PAID':'UNPAID',settlementId:byId.get(x.missionId)??null})),total,page,limit};},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
}
