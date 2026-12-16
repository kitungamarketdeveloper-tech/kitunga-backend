import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { ACTIVE_MISSION_STATES } from './mission.policy';
import { nextPreparation,preparationStatus,preparationView,type PreparationAction } from './preparation.policy';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
type Command={requestId:string;expectedRevision:number;action:PreparationAction;reason?:string};
@Injectable()
export class PreparationService{
 constructor(private readonly db:PrismaService){}
 private async principal(tx:Tx,i:Identity,admin:boolean,write:boolean){
  const role=admin?'ADMIN':'FARMER';
  if(i.role!==role)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==role)throw new UnauthorizedException();
  if(admin&&(!s.mfaVerifiedAt||!can(s.user,write?'orders.preparation.manage':'orders.read')))throw new ForbiddenException();
 }
 private async order(tx:Tx,i:Identity,id:string,admin:boolean){
  const o=await tx.farmerOrder.findFirst({where:{id,...(admin?{}:{farmerId:i.userId})},include:{preparation:true,checkout:{select:{status:true}}}});
  if(!o)throw new NotFoundException();return o;
 }
 async history(i:Identity,id:string,admin=false){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,admin,false);
   const o=await this.order(tx,i,id,admin);
   const events=await tx.preparationEvent.findMany({where:{orderId:id},orderBy:{revision:'desc'},take:100,select:{id:true,action:true,previousStatus:true,nextStatus:true,revision:true,reason:true,createdAt:true}});
   return {orderId:id,...preparationView(o.checkout.status,o.preparation,true),events};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 change(i:Identity,id:string,d:Command,admin=false){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   await this.principal(tx,i,admin,true);
   const o=await this.order(tx,i,id,admin),current=o.preparation;
   const reason=d.reason==null?null:d.reason.trim();
   const previous=await tx.preparationEvent.findUnique({where:{orderId_requestId:{orderId:id,requestId:d.requestId}}});
   if(previous){
    if(previous.actorId!==i.userId||previous.action!==d.action||previous.reason!==reason||previous.revision!==d.expectedRevision+1)throw new ConflictException('Référence de préparation déjà utilisée');
    return {orderId:id,...preparationView(o.checkout.status,current,true),replayed:true,eventRevision:previous.revision};
   }
   if(await tx.riderMission.findFirst({where:{orderId:id,status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}},select:{id:true}}))throw new ConflictException('Mission active : contacter l’administration pour révocation');
   const revision=current?.revision??0;
   if(revision!==d.expectedRevision||revision>=2000000000)throw new ConflictException('Révision de préparation obsolète');
   const status=preparationStatus(o.checkout.status,current);
   let next:string;
   try{next=nextPreparation(o.checkout.status,status,d.action,i.role,reason);}
   catch(e){
    const message=e instanceof Error?e.message:'INVALID_TRANSITION';
    if(message==='PAYMENT_REQUIRED')throw new ConflictException('Paiement confirmé en séquestre requis');
    if(message==='ROLE_FORBIDDEN')throw new ForbiddenException();
    if(message.startsWith('REASON'))throw new BadRequestException('Motif obligatoire ou non autorisé');
    throw new ConflictException('Transition de préparation non autorisée');
   }
   const now=new Date();
   const data={status:next,revision:revision+1,reason:next==='BLOCKED'?reason:null,startedAt:current?.startedAt??(next==='PREPARING'?now:null),readyAt:next==='READY'?now:null};
   const saved=current?await tx.orderPreparation.update({where:{orderId:id},data}):await tx.orderPreparation.create({data:{orderId:id,...data}});
   await tx.preparationEvent.create({data:{orderId:id,requestId:d.requestId,actorId:i.userId,action:d.action,previousStatus:status,nextStatus:next,revision:revision+1,reason}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:o.farmerId,action:'ORDER_PREPARATION_'+d.action,details:{orderId:id,previousStatus:status,nextStatus:next,revision:revision+1,reason}}});
   return {orderId:id,...preparationView(o.checkout.status,saved,true),replayed:false,eventRevision:revision+1};
  });
 }
}
