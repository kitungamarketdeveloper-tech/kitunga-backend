import { ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException,BadRequestException } from '@nestjs/common';
import { Prisma,type RiderMission } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can,type Permission } from '../roles/permissions';
import { RiderOperationService } from '../partners/rider-operation.service';
import { ACTIVE_MISSION_STATES,REVOCABLE_MISSION_STATES,missionEligible,nextMission,nextJourney,ARRIVAL_RADIUS_METERS,ARRIVAL_MAX_ACCURACY_METERS } from './mission.policy';
import type { AssignMissionDto,MissionQuery,MissionRevisionDto } from './missions.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
const detailInclude={order:{include:{checkout:{select:{status:true,deliverySnapshot:true,currency:true,segment:true}},preparation:true,lines:{select:{productSnapshot:true,saleUnit:true,quantity:true,stockPerSale:true,stockUnit:true}}}},events:{orderBy:{revision:'asc' as const},select:{action:true,revision:true,reason:true,createdAt:true}}} satisfies Prisma.RiderMissionInclude;
type Detail=Prisma.RiderMissionGetPayload<{include:typeof detailInclude}>;
function detailView(m:Detail,admin:boolean){
 const {order,events,...mission}=m;
 const {checkout,pickupSnapshot,lines}=order;
 const showLocation=admin||(m.status!=='ASSIGNED'&&ACTIVE_MISSION_STATES.includes(m.status)&&missionEligible(checkout.status,order.preparation?.status));
 return {...mission,orderReference:order.reference,checkoutId:order.checkoutId,paymentStatus:checkout.status,preparationStatus:order.preparation?.status??null,lines,events,
  ...(showLocation?{pickupSnapshot,deliverySnapshot:checkout.deliverySnapshot}:{}),pickupAllowed:m.status==='ACCEPTED'&&missionEligible(checkout.status,order.preparation?.status)};
}
@Injectable()
export class MissionsService{
 constructor(private readonly db:PrismaService,private readonly riders:RiderOperationService){}
 private async principal(tx:Tx,i:Identity,role:'ADMIN'|'RIDER'|'FARMER',permission?:Permission){
  if(i.role!==role)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true,riderIdentity:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==role)throw new UnauthorizedException();
  if(role==='ADMIN'&&(!s.mfaVerifiedAt||!permission||!can(s.user,permission)))throw new ForbiddenException();
  if(role==='RIDER'&&(!s.user.riderIdentity?.activatedAt||!s.user.passwordHash))throw new UnauthorizedException();
 }
 private async locked<T>(i:Identity,role:'ADMIN'|'RIDER'|'FARMER',permission:Permission|undefined,fn:(tx:Tx)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   await this.principal(tx,i,role,permission);return fn(tx);
  },{timeout:20000});
 }
 private async readyOrder(tx:Tx,id:string){
  const o=await tx.farmerOrder.findUnique({where:{id},include:{preparation:true,checkout:{select:{status:true}},farmer:{select:{active:true,role:true,partnerProfiles:{where:{role:'FARMER'},select:{catalogEligible:true}}}}}});
  if(!o)throw new NotFoundException();
  if(await tx.riderMission.findFirst({where:{orderId:id,status:'DELIVERED'},select:{id:true}}))throw new ConflictException('Commande déjà livrée');
  if(!missionEligible(o.checkout.status,o.preparation?.status))throw new ConflictException('Commande payée en séquestre et prête requise');
  if(!o.farmer.active||o.farmer.role!=='FARMER'||!o.farmer.partnerProfiles[0]?.catalogEligible)throw new ConflictException('Producteur non conforme');
  const [zone]=await tx.$queryRaw<{code:string}[]>`SELECT z.code FROM delivery_zones z JOIN farmer_orders o ON o.id=${id}
   WHERE z.active AND ST_Covers(kitunga_zone_geometry(z.polygon),kitunga_snapshot_geography(o."pickupSnapshot")::geometry)
   AND EXISTS(SELECT 1 FROM delivery_zones dz JOIN checkouts c ON c.id=o."checkoutId" WHERE dz.active AND ST_Covers(kitunga_zone_geometry(dz.polygon),kitunga_snapshot_geography(c."deliverySnapshot")::geometry))
   ORDER BY z.priority,z.code LIMIT 1`;
  if(!zone)throw new ConflictException('Points de collecte ou livraison hors couverture');
  return {o,zone:zone.code};
 }
 private async candidateRows(tx:Tx,orderId:string,zone:string,radius:number){
  return tx.$queryRaw<{riderId:string;employeeCode:string;firstName:string;lastName:string;vehicleType:string;distanceMeters:number}[]>`
   SELECT u.id AS "riderId",ri."employeeCode",ri."firstName",ri."lastName",p."vehicleType",
    round(ST_Distance(kitunga_geography(op."lastLongitude",op."lastLatitude"),kitunga_snapshot_geography(o."pickupSnapshot"),true))::integer AS "distanceMeters"
   FROM rider_operations op JOIN users u ON u.id=op."userId" JOIN rider_identities ri ON ri."userId"=u.id
   JOIN partner_profiles p ON p."userId"=u.id AND p.role='RIDER'
   JOIN farmer_orders o ON o.id=${orderId}
   JOIN LATERAL (SELECT k.status,k."policyVersion" FROM kyc_requests k WHERE k."userId"=u.id AND k.role='RIDER' AND k.revision=p.revision ORDER BY k."createdAt" DESC,k.id DESC LIMIT 1) k ON true
   WHERE u.active AND u.role='RIDER' AND u."passwordHash" IS NOT NULL AND u."passwordHash"<>'' AND ri."activatedAt" IS NOT NULL
    AND p."firstName"=ri."firstName" AND p."lastName"=ri."lastName" AND btrim(p."firstName")<>'' AND btrim(p."lastName")<>'' AND btrim(p.commune)<>'' AND btrim(p.address)<>''
    AND p."vehicleType" IN ('MOTORCYCLE','BICYCLE','CAR','OTHER') AND p.latitude BETWEEN -90 AND 90 AND p.longitude BETWEEN -180 AND 180
    AND k.status='APPROVED' AND k."policyVersion"=2 AND op.available AND op."currentMissionId" IS NULL AND op.zone=${zone}
    AND op."locationObservedAt">=CURRENT_TIMESTAMP-INTERVAL '5 minutes' AND op."locationObservedAt"<=CURRENT_TIMESTAMP+INTERVAL '15 seconds'
    AND op."locationReceivedAt">=CURRENT_TIMESTAMP-INTERVAL '5 minutes' AND op."lastLatitude" IS NOT NULL AND op."lastLongitude" IS NOT NULL
    AND ST_DWithin(kitunga_geography(op."lastLongitude",op."lastLatitude"),kitunga_snapshot_geography(o."pickupSnapshot"),${radius}::double precision,true)
   ORDER BY "distanceMeters",u.id LIMIT 50`;
 }
 async candidates(i:Identity,id:string,radius:number){
  return this.locked(i,'ADMIN','missions.assign',async tx=>{
   if(!can((await tx.user.findUniqueOrThrow({where:{id:i.userId},include:{permissions:true}})),'riders.location.read'))throw new ForbiddenException();
   const {zone}=await this.readyOrder(tx,id);const rows=await this.candidateRows(tx,id,zone,radius);
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'MISSION_CANDIDATES_READ',details:{radiusMeters:radius,count:rows.length}}});
   return {orderId:id,zone,method:'WGS84_GEODESIC',radiusMeters:radius,items:rows};
  });
 }
 async ready(i:Identity,q:MissionQuery){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,'ADMIN','missions.read');
   const where:Prisma.FarmerOrderWhereInput={checkout:{status:'PAID_ESCROW'},preparation:{is:{status:'READY'}},missions:{none:{status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}}}};
   const [rows,total]=await Promise.all([tx.farmerOrder.findMany({where,select:{id:true,reference:true,farmerId:true,checkoutId:true,preparation:{select:{readyAt:true}}},orderBy:[{createdAt:'asc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.farmerOrder.count({where})]);
   return {items:rows,total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 private async event(tx:Tx,m:RiderMission,actorId:string,requestId:string,action:string,reason:string|null){
  await tx.missionEvent.create({data:{missionId:m.id,actorId,requestId,action,revision:m.revision,reason}});
  await tx.accessAudit.create({data:{actorId,targetId:m.riderId,action:'MISSION_'+action,details:{missionId:m.id,orderId:m.orderId,revision:m.revision,reason}}});
 }
 private async release(tx:Tx,m:RiderMission,actor:string,requestId:string,action:'REJECT'|'REVOKE',reason:string){
  if(await tx.missionIncident.findFirst({where:{missionId:m.id,resolvedAt:null}}))throw new ConflictException('Incident non résolu');
  const status=nextMission(m.status,action,action==='REVOKE'?'ADMIN':'RIDER',reason);
  const saved=await tx.riderMission.update({where:{id:m.id},data:{status,revision:{increment:1},reason,closedAt:new Date()}});
  const changed=await tx.riderOperation.updateMany({where:{userId:m.riderId,currentMissionId:m.id},data:{currentMissionId:null}});
  if(changed.count!==1)throw new ConflictException('Occupation Rider incohérente');
  await this.event(tx,saved,actor,requestId,action,reason);return saved;
 }
 assign(i:Identity,id:string,d:AssignMissionDto){
  return this.locked(i,'ADMIN','missions.assign',async tx=>{
   const reason=d.reason?.trim()??null;
   if(d.replacesMissionId?(!reason||reason.length<5||reason.length>500):reason!==null)throw new BadRequestException('Motif requis uniquement pour une réaffectation');
   const prior=await tx.missionEvent.findUnique({where:{actorId_requestId:{actorId:i.userId,requestId:d.requestId}},include:{mission:true}});
   if(prior){
    const m=prior.mission,old=m.replacesMissionId?await tx.riderMission.findUnique({where:{id:m.replacesMissionId}}):null;
    if(prior.action!=='ASSIGN'||m.orderId!==id||m.riderId!==d.riderId||m.replacesMissionId!==(d.replacesMissionId??null)||(old?.reason??null)!==reason)throw new ConflictException('Référence de mission déjà utilisée');
    return {...m,replayed:true};
   }
   const {zone}=await this.readyOrder(tx,id);
   const active=await tx.riderMission.findFirst({where:{orderId:id,status:{in:ACTIVE_MISSION_STATES}}});
   if(active&&!REVOCABLE_MISSION_STATES.includes(active.status))throw new ConflictException('Transfert de marchandises engagé : réaffectation interdite');
   if(active&&(!d.replacesMissionId||active.id!==d.replacesMissionId||active.riderId===d.riderId))throw new ConflictException('Mission active ou réaffectation obsolète');
   if(!active&&d.replacesMissionId)throw new ConflictException('Mission à remplacer absente');
   const eligibility=await this.riders.assertAssignableInTransaction(tx,d.riderId,zone);
   const [distance]=await tx.$queryRaw<{ok:boolean}[]>`SELECT ST_DWithin(kitunga_geography(op."lastLongitude",op."lastLatitude"),kitunga_snapshot_geography(o."pickupSnapshot"),50000,true) AS ok FROM rider_operations op JOIN farmer_orders o ON o.id=${id} WHERE op."userId"=${d.riderId}`;
   if(!distance?.ok)throw new ConflictException('Rider hors rayon maximal de collecte');
   if(active)await this.release(tx,active,i.userId,randomUUID(),'REVOKE',reason!);
   const [seq]=await tx.$queryRaw<{n:bigint}[]>`SELECT nextval('kitunga_mission_reference_seq') AS n`;
   const m=await tx.riderMission.create({data:{reference:'KTM'+seq.n.toString().padStart(8,'0'),orderId:id,riderId:d.riderId,zoneCode:zone,profileRevision:eligibility.profileRevision,status:'ASSIGNED',revision:1,assignedBy:i.userId,replacesMissionId:active?.id??null}});
   await tx.riderOperation.update({where:{userId:d.riderId},data:{currentMissionId:m.id}});
   await this.event(tx,m,i.userId,d.requestId,'ASSIGN',null);return {...m,replayed:false};
  });
 }
 decision(i:Identity,id:string,d:MissionRevisionDto&{action:'ACCEPT'|'REJECT'|'REVOKE';reason?:string},admin=false){
  return this.locked(i,admin?'ADMIN':'RIDER',admin?'missions.assign':undefined,async tx=>{
   const m=await tx.riderMission.findFirst({where:{id,...(admin?{}:{riderId:i.userId})}});if(!m)throw new NotFoundException();
   const reason=d.reason?.trim()??null;
   const prior=await tx.missionEvent.findUnique({where:{actorId_requestId:{actorId:i.userId,requestId:d.requestId}}});
   if(prior){
    if(prior.missionId!==id||prior.action!==d.action||prior.reason!==reason||prior.revision!==d.expectedRevision+1)throw new ConflictException('Référence de mission déjà utilisée');
    return {...m,replayed:true};
   }
   if(await tx.missionIncident.findFirst({where:{missionId:id,resolvedAt:null}}))throw new ConflictException('Incident non résolu');
   if(m.revision!==d.expectedRevision)throw new ConflictException('Révision de mission obsolète');
   try{nextMission(m.status,d.action,i.role,reason);}catch{throw new ConflictException('Transition de mission non autorisée ou motif invalide');}
   if(d.action==='ACCEPT'){
    const {zone}=await this.readyOrder(tx,m.orderId);
    if(zone!==m.zoneCode)throw new ConflictException('Zone de collecte modifiée');
    const eligibility=await this.riders.assertAssignableInTransaction(tx,m.riderId,zone,m.id);
    if(eligibility.profileRevision!==m.profileRevision)throw new ConflictException('Profil Rider modifié');
    const saved=await tx.riderMission.update({where:{id},data:{status:'ACCEPTED',revision:{increment:1},acceptedAt:new Date()}});
    await this.event(tx,saved,i.userId,d.requestId,'ACCEPT',null);return {...saved,replayed:false};
   }
   return {...await this.release(tx,m,i.userId,d.requestId,d.action,reason!),replayed:false};
  });
 }
 journey(i:Identity,id:string,d:MissionRevisionDto&{action:string},farmer=false){
  return this.locked(i,farmer?'FARMER':'RIDER',undefined,async tx=>{
   const m=await tx.riderMission.findFirst({where:{id,...(farmer?{order:{farmerId:i.userId}}:{riderId:i.userId})},include:{order:{include:{preparation:true,checkout:{select:{status:true}}}}}});
   if(!m)throw new NotFoundException();
   const prior=await tx.missionEvent.findUnique({where:{actorId_requestId:{actorId:i.userId,requestId:d.requestId}}});
   if(prior){
    if(prior.missionId!==id||prior.action!==d.action||prior.revision!==d.expectedRevision+1)throw new ConflictException('Référence de mission déjà utilisée');
    const {order,...safe}=m;return {...safe,replayed:true};
   }
   if(await tx.missionIncident.findFirst({where:{missionId:id,resolvedAt:null}}))throw new ConflictException('Incident non résolu');
   if(m.revision!==d.expectedRevision||m.revision>=2000000000)throw new ConflictException('Révision de mission obsolète');
   if(!missionEligible(m.order.checkout.status,m.order.preparation?.status))throw new ConflictException('Commande payée en séquestre et prête requise');
   let status:string;try{status=nextJourney(m.status,d.action,i.role);}catch{throw new ConflictException('Transition de collecte/livraison non autorisée');}
   const op=await tx.riderOperation.findUnique({where:{userId:m.riderId},include:{user:{select:{active:true,role:true}}}});
   if(!op||op.currentMissionId!==id||!op.user.active||op.user.role!=='RIDER')throw new ConflictException('Rider ou occupation non conforme');
   // Revalidate the same rider/profile before pickup, even when declared off duty while occupied.
   if(['START_PICKUP','ARRIVE_PICKUP','ACK_PICKUP','CONFIRM_HANDOVER'].includes(d.action)){
    const eligibility=await this.riders.assertAssignableInTransaction(tx,m.riderId,m.zoneCode,m.id);
    if(eligibility.profileRevision!==m.profileRevision)throw new ConflictException('Profil Rider modifié');
   }
   if(['ARRIVE_PICKUP','ACK_PICKUP','CONFIRM_HANDOVER','ARRIVE_DELIVERY'].includes(d.action)){
    const [point]=await tx.$queryRaw<{near:boolean}[]>`SELECT ST_DWithin(kitunga_geography(op."lastLongitude",op."lastLatitude"),
     kitunga_snapshot_geography(CASE WHEN ${d.action}='ARRIVE_DELIVERY' THEN c."deliverySnapshot" ELSE o."pickupSnapshot" END),${ARRIVAL_RADIUS_METERS}::double precision,true) AS near
     FROM rider_operations op JOIN farmer_orders o ON o.id=${m.orderId} JOIN checkouts c ON c.id=o."checkoutId"
     WHERE op."userId"=${m.riderId} AND op."locationObservedAt">=CURRENT_TIMESTAMP-INTERVAL '5 minutes'
     AND op."locationObservedAt"<=CURRENT_TIMESTAMP+INTERVAL '15 seconds' AND op."locationReceivedAt">=CURRENT_TIMESTAMP-INTERVAL '5 minutes'
     AND op."lastAccuracy" IS NOT NULL AND op."lastAccuracy"<=${ARRIVAL_MAX_ACCURACY_METERS}`;
    if(!point?.near)throw new ConflictException('Position GPS récente et précise à proximité requise');
   }
   const saved=await tx.riderMission.update({where:{id},data:{status,revision:{increment:1}}});
   await this.event(tx,saved,i.userId,d.requestId,d.action,null);
   return {...saved,replayed:false};
  });
 }
 async farmerJourney(i:Identity,orderId:string,d:MissionRevisionDto&{missionId:string}){
  // The mutation rechecks ownership and mission identity inside its transaction.
  const m=await this.db.riderMission.findFirst({where:{id:d.missionId,orderId,order:{farmerId:i.userId}},select:{id:true}});
  if(!m)throw new NotFoundException();
  return this.journey(i,m.id,{...d,action:'CONFIRM_HANDOVER'},true);
 }
 async list(i:Identity,q:MissionQuery,admin=false){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,admin?'ADMIN':'RIDER',admin?'missions.read':undefined);
   const where={...(admin?{}:{riderId:i.userId}),status:q.status};
   const [rows,total]=await Promise.all([tx.riderMission.findMany({where,include:{order:{select:{reference:true}}},orderBy:[{assignedAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.riderMission.count({where})]);
   return {items:rows.map(({order,...m})=>({...m,orderReference:order.reference})),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async detail(i:Identity,id:string,admin=false){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,admin?'ADMIN':'RIDER',admin?'missions.read':undefined);
   const m=await tx.riderMission.findFirst({where:{id,...(admin?{}:{riderId:i.userId})},include:detailInclude});if(!m)throw new NotFoundException();
   return detailView(m,admin);
  });
 }
}
