import { ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { TrackingPoint,TRACKING_STATES,CUSTOMER_TRACKING_STATES,trackingFresh,trackingView,routingTarget,validPoint } from './tracking.policy';
import { RoutingService } from './routing.service';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
export type TrackingScope='CUSTOMER'|'ADMIN'|'RIDER';
@Injectable()
export class TrackingService{
 constructor(private readonly db:PrismaService,private readonly redis:RedisService,private readonly routing:RoutingService){}
 async identity(userId:string,sessionId:string):Promise<Identity>{
  const s=await this.db.session.findUnique({where:{id:sessionId},include:{user:true}});
  if(!s||s.userId!==userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||(s.user.role==='ADMIN'&&!s.mfaVerifiedAt))throw new UnauthorizedException();
  return {userId,sessionId,role:s.user.role,phone:s.user.phone};
 }
 private async authorize(tx:Tx,i:Identity,scope:TrackingScope){
  if(i.role!==scope)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true,riderIdentity:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==scope)throw new UnauthorizedException();
  if(scope==='ADMIN'&&(!s.mfaVerifiedAt||!can(s.user,'missions.read')||!can(s.user,'riders.location.read')))throw new ForbiddenException();
  if(scope==='RIDER'&&(!s.user.riderIdentity?.activatedAt||!s.user.passwordHash))throw new UnauthorizedException();
 }
 async snapshot(i:Identity,id:string,scope:TrackingScope,withRoute=false,audit=false){
  const data=await this.db.$transaction(async tx=>{
   await this.authorize(tx,i,scope);
   const m=await tx.riderMission.findFirst({where:scope==='CUSTOMER'?{orderId:id,order:{checkout:{customerId:i.userId}},status:{in:TRACKING_STATES}}:{id,...(scope==='RIDER'?{riderId:i.userId}:{})},include:{order:{include:{checkout:{select:{status:true,deliverySnapshot:true}},preparation:true}},currentOperation:true,rider:{select:{active:true,role:true}}}});
   if(!m){
    if(scope==='CUSTOMER'&&await tx.farmerOrder.findFirst({where:{id,checkout:{customerId:i.userId}},select:{id:true}}))return {mission:null,point:null,target:null};
    throw new NotFoundException();
   }
   if(audit&&scope==='ADMIN')await tx.accessAudit.create({data:{actorId:i.userId,targetId:m.id,action:'MISSION_TRACKING_READ',details:{}}});
   const usable=m.order.checkout.status==='PAID_ESCROW'&&m.order.preparation?.status==='READY'&&m.currentOperation?.userId===m.riderId&&m.rider.active&&m.rider.role==='RIDER'&&TRACKING_STATES.includes(m.status)&&(scope!=='CUSTOMER'||CUSTOMER_TRACKING_STATES.includes(m.status));
   const mission={reference:m.reference,status:m.status,...(scope==='CUSTOMER'?{}:{id:m.id})};
   if(!usable)return {mission,point:null,target:null};
   const start=scope==='CUSTOMER'?await tx.missionEvent.findFirst({where:{missionId:m.id,action:'START_DELIVERY'},select:{createdAt:true}}):null;
   if(scope==='CUSTOMER'&&!start)return {mission,point:null,target:null};
   const p=await tx.missionTrackingPoint.findFirst({where:{missionId:m.id,...(start?{observedAt:{gte:start.createdAt},receivedAt:{gte:start.createdAt}}:{})},orderBy:{observedAt:'desc'}});
   const targetType=routingTarget(m.status);
   const target=targetType==='PICKUP'?m.order.pickupSnapshot:targetType==='DELIVERY'?m.order.checkout.deliverySnapshot:null;
   return {mission,point:p,target:validPoint(target)?target:null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const p=data.point,now=new Date(),fresh=!!p&&trackingFresh(p,now);
  let point:TrackingPoint|null=p;
  // Short-lived immutable point cache; only after current DB authorization and point selection.
  if(p&&fresh){
   const key='kitunga:tracking:point:'+p.id.toString();
   try{const raw=await this.redis.client.get(key);if(raw){const c=JSON.parse(raw) as {latitude:number;longitude:number;accuracy:number|null;observedAt:string;receivedAt:string};if(validPoint(c)&&c.observedAt===p.observedAt.toISOString()&&c.receivedAt===p.receivedAt.toISOString())point={...c,observedAt:p.observedAt,receivedAt:p.receivedAt};}else await this.redis.client.set(key,JSON.stringify({latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,observedAt:p.observedAt,receivedAt:p.receivedAt}),'EX',60);}catch{/* database fallback */}
  }
  const route=withRoute&&fresh&&point&&data.target&&p?await this.routing.route(p.missionId+':'+p.id+':'+data.mission?.status,point,data.target):null;
  // Never label a stale point or a failed routing response as live.
  const stillFresh=!!point&&trackingFresh(point,new Date());
  return {mission:data.mission,location:stillFresh&&point?trackingView(point,scope==='CUSTOMER'):null,locationStatus:stillFresh?'LIVE':p?'STALE':'UNAVAILABLE',lastObservedAt:p?.observedAt??null,
   routing:stillFresh&&route?{provider:'OSRM',...route,estimatedArrivalAt:new Date(Date.parse(route.calculatedAt)+route.durationSeconds*1000)}:null};
 }
 async fleet(i:Identity,after?:string,audit=true){
  return this.db.$transaction(async tx=>{
   await this.authorize(tx,i,'ADMIN');
   const now=new Date();
   const rows=await tx.riderMission.findMany({where:{closedAt:null,...(after?{id:{gt:after}}:{})},orderBy:{id:'asc'},take:201,select:{id:true,reference:true,status:true,riderId:true,zoneCode:true,assignedAt:true,orderId:true,currentOperation:{select:{userId:true}},rider:{select:{active:true,role:true}},order:{select:{preparation:{select:{status:true}},checkout:{select:{status:true}}}},trackingPoints:{orderBy:{observedAt:'desc'},take:1}}});
   if(audit)await tx.accessAudit.create({data:{actorId:i.userId,action:'MISSION_TRACKING_FLEET_READ',targetId:i.userId,details:{limit:200}}});
   return {asOf:now,items:rows.slice(0,200).map(m=>{
    const usable=m.order.checkout.status==='PAID_ESCROW'&&m.order.preparation?.status==='READY'&&m.currentOperation?.userId===m.riderId&&m.rider.active&&m.rider.role==='RIDER'&&TRACKING_STATES.includes(m.status);
    const p=usable?m.trackingPoints[0]:undefined;
    const live=!!p&&trackingFresh(p,now);
    return {id:m.id,reference:m.reference,status:m.status,riderId:m.riderId,zoneCode:m.zoneCode,assignedAt:m.assignedAt,orderId:m.orderId,location:live&&p?trackingView(p,false):null,locationStatus:live?'LIVE':p?'STALE':'UNAVAILABLE',lastObservedAt:p?.observedAt??null};
   }),nextAfter:rows.length>200?rows[199].id:null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async history(i:Identity,id:string,limit:number,before?:string){
  return this.db.$transaction(async tx=>{
   await this.authorize(tx,i,'ADMIN');
   if(!await tx.riderMission.findUnique({where:{id},select:{id:true}}))throw new NotFoundException();
   const rows=await tx.missionTrackingPoint.findMany({where:{missionId:id,receivedAt:{gte:new Date(Date.now()-30*86400000)},...(before?{observedAt:{lt:new Date(before)}}:{})},orderBy:{observedAt:'desc'},take:limit+1});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'MISSION_TRACKING_HISTORY_READ',details:{limit}}});
   const page=rows.slice(0,limit);return {items:page.map(p=>trackingView(p,false)),nextBefore:rows.length>limit?page[page.length-1].observedAt.toISOString():null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
