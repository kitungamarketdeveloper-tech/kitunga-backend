import { Injectable,ForbiddenException,UnauthorizedException,ConflictException,NotFoundException,BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { can,type Permission } from '../roles/permissions';
import type { AuthRequest } from '../auth/auth.guard';
type Tx=Prisma.TransactionClient;type I=AuthRequest['identity'];
@Injectable()
export class DisputesService{
 constructor(private db:PrismaService,private ledger:LedgerService){}
 private async auth(tx:Tx,i:I,p:Permission='disputes.read'){
 const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
 if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==i.role)throw new UnauthorizedException();
 if(i.role==='ADMIN'){if(!s.mfaVerifiedAt||!can(s.user,p))throw new ForbiddenException();}
 else if(!['CUSTOMER','FARMER'].includes(i.role)||p!=='disputes.read')throw new ForbiddenException();
 }
 private async order(tx:Tx,i:I,id:string){
 const o=await tx.farmerOrder.findFirst({where:{id,...(i.role==='CUSTOMER'?{checkout:{customerId:i.userId}}:i.role==='FARMER'?{farmerId:i.userId}:{})},include:{escrow:true}});
 if(!o)throw new NotFoundException();return o;
 }
 private async dossier(tx:Tx,i:I,id:string){const d=await tx.disputeCase.findUnique({where:{id},include:{decision:true}});if(!d)throw new NotFoundException();await this.order(tx,i,d.orderId);return d;}
 private async audit(tx:Tx,i:I,id:string,action:string){await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action,details:{}}});}
 async open(i:I,orderId:string,reason:string){return this.db.$transaction(async tx=>{
 await this.ledger.lockInTransaction(tx);await this.auth(tx,i,i.role==='ADMIN'?'disputes.manage':'disputes.read');
 const o=await this.order(tx,i,orderId);if(!o.escrow||!['HELD','DISPUTED','RELEASED'].includes(o.escrow.state))throw new ConflictException('Commande sans séquestre');
 if(reason.trim().length<10)throw new BadRequestException();
 const existing=await tx.disputeCase.findFirst({where:{orderId,status:'OPEN'}});if(existing)return existing;
 const d=await tx.disputeCase.create({data:{orderId,openedBy:i.userId,reason:reason.trim()}});await this.audit(tx,i,d.id,'DISPUTE_OPENED');return d;
 });}
 async detail(i:I,id:string,page:number,limit:number){return this.db.$transaction(async tx=>{await this.auth(tx,i);const d=await this.dossier(tx,i,id);const [messages,total]=await Promise.all([tx.disputeMessage.findMany({where:{caseId:id},orderBy:[{createdAt:'asc'},{id:'asc'}],skip:(page-1)*limit,take:limit}),tx.disputeMessage.count({where:{caseId:id}})]);return {...d,messages,total,page,limit};},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 async list(i:I,page:number,limit:number){return this.db.$transaction(async tx=>{await this.auth(tx,i);const orders=i.role==='ADMIN'?null:await tx.farmerOrder.findMany({where:i.role==='CUSTOMER'?{checkout:{customerId:i.userId}}:{farmerId:i.userId},select:{id:true}});const where=orders?{orderId:{in:orders.map(o=>o.id)}}:{};const [items,total]=await Promise.all([tx.disputeCase.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit}),tx.disputeCase.count({where})]);return {items,total,page,limit};},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 async message(i:I,id:string,body:string){return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i,i.role==='ADMIN'?'disputes.manage':'disputes.read');const d=await this.dossier(tx,i,id);if(d.status!=='OPEN')throw new ConflictException('Dossier clôturé');if(!body.trim())throw new BadRequestException();return tx.disputeMessage.create({data:{caseId:id,actorId:i.userId,body:body.trim()}});});}
 async propose(i:I,id:string,action:string,reason:string){return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i,'disputes.manage');const d=await this.dossier(tx,i,id);if(d.status!=='OPEN'||d.decision)throw new ConflictException('Décision existante ou dossier clôturé');if(reason.trim().length<10)throw new BadRequestException();const result=await tx.disputeDecision.create({data:{caseId:id,action,reason:reason.trim(),proposedBy:i.userId}});await this.audit(tx,i,id,'DISPUTE_DECISION_PROPOSED');return result;});}
 async approve(i:I,id:string){return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i,'disputes.approve');const d=await this.dossier(tx,i,id);if(!d.decision||d.decision.proposedBy===i.userId)throw new ForbiddenException('Double contrôle requis');if(d.decision.approvedAt)return d.decision;if(d.status!=='OPEN')throw new ConflictException();if(d.decision.action==='RELEASE_VERIFIED')throw new ConflictException('Exécution de libération non homologuée ; dossier maintenu ouvert');const now=new Date();const saved=await tx.disputeDecision.update({where:{caseId:id},data:{approvedBy:i.userId,approvedAt:now}});if(saved.action==='DISMISS')await tx.disputeCase.update({where:{id},data:{status:'CLOSED',closedAt:now}});await this.audit(tx,i,id,'DISPUTE_DECISION_APPROVED');return saved;});}
}
