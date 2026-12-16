import { BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { riderEligible } from '../auth/rider-auth.policy';
import { can } from '../roles/permissions';
import { effectiveKyc } from './partner.policy';
import { locationFresh,operationView,riderProfileComplete,riderReadiness,observedTimeValid,LOCATION_MIN_INTERVAL_MS } from './rider-operation.policy';
import type { RiderAvailabilityDto,RiderLocationDto,RiderZoneDto } from './rider-operation.dto';
type Identity=AuthRequest['identity'];
const clearLocation={lastLatitude:null,lastLongitude:null,lastAccuracy:null,locationObservedAt:null,locationReceivedAt:null};
@Injectable()
export class RiderOperationService{
 constructor(private readonly db:PrismaService){}
 private async locked<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){return this.db.$transaction(async tx=>{await this.lock(tx);return fn(tx);});}
 private async lock(tx:Prisma.TransactionClient){await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;}
 private async state(tx:Prisma.TransactionClient,id:string){
  const u=await tx.user.findFirst({where:{id,role:'RIDER'},include:{riderIdentity:true,riderOperation:true,partnerProfiles:{where:{role:'RIDER'},take:1}}});
  if(!u)throw new NotFoundException('Rider introuvable');
  const p=u.partnerProfiles[0],r=p?await tx.kycRequest.findFirst({where:{userId:id,role:'RIDER',revision:p.revision},orderBy:[{createdAt:'desc'},{id:'desc'}]}):null;
  const kyc=effectiveKyc(p?.revision??0,r?.policyVersion===2?r:null);
  const profileComplete=riderProfileComplete(p)&&!!u.riderIdentity&&p.firstName===u.riderIdentity.firstName&&p.lastName===u.riderIdentity.lastName;
  return {u,p,kyc,profileComplete,activated:!!u.riderIdentity?.activatedAt&&!!u.passwordHash};
 }
 private async self(tx:Prisma.TransactionClient,i:Identity){
  if(i.role!=='RIDER')throw new ForbiddenException();
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
  const s=await this.state(tx,i.userId),session=await tx.session.findUnique({where:{id:i.sessionId}});
  if(!riderEligible(s.u,'RECOVERY')||s.u.phone!==i.phone||!session||session.userId!==i.userId||session.revokedAt||session.expiresAt<=new Date())throw new UnauthorizedException();
  return s;
 }
 private readiness(s:Awaited<ReturnType<RiderOperationService['state']>>,now:Date){return riderReadiness({active:s.u.active,activated:s.activated,profileComplete:s.profileComplete,kycStatus:s.kyc.status,op:s.u.riderOperation},now);}
 private result(s:Awaited<ReturnType<RiderOperationService['state']>>,now:Date){return {...operationView(s.u.riderOperation,now),profileComplete:s.profileComplete,kycStatus:s.kyc.status,...this.readiness(s,now)};}
 async own(i:Identity){return this.locked(async tx=>this.result(await this.self(tx,i),new Date()));}
 async admin(id:string){return this.locked(async tx=>this.result(await this.state(tx,id),new Date()));}
 async setZone(actorId:string,id:string,dto:RiderZoneDto){return this.locked(async tx=>{
  const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});
  if(!actor||!can(actor,'riders.manage'))throw new ForbiddenException();
  const s=await this.state(tx,id);
  if(!s.u.riderIdentity)throw new ConflictException('Compte Rider non provisionné');
  if(s.u.riderOperation?.currentMissionId)throw new ConflictException('Mission en cours');
  if(s.u.riderOperation?.zone===dto.zone)return this.result(s,new Date());
  const data={zone:dto.zone,available:false,availabilityChangedAt:new Date(),...clearLocation};
  const op=await tx.riderOperation.upsert({where:{userId:id},create:{userId:id,...data},update:data});
  await tx.accessAudit.create({data:{actorId,targetId:id,action:'RIDER_ZONE_CHANGED',details:{before:s.u.riderOperation?.zone??null,after:dto.zone,reason:dto.reason}}});
  return this.result({...s,u:{...s.u,riderOperation:op}},new Date());
 });}
 async setAvailable(i:Identity,dto:RiderAvailabilityDto){return this.locked(async tx=>{
  const s=await this.self(tx,i),now=new Date();
  if(dto.available&&!this.readiness(s,now).canGoAvailable)throw new ConflictException('Profil, KYC et zone doivent être validés');
  if((s.u.riderOperation?.available??false)===dto.available)return this.result(s,now);
  const data={available:dto.available,availabilityChangedAt:now,...(!dto.available&&!s.u.riderOperation?.currentMissionId?clearLocation:{})};
  const op=await tx.riderOperation.upsert({where:{userId:i.userId},create:{userId:i.userId,zone:s.u.riderOperation?.zone??null,...data},update:data});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:i.userId,action:'RIDER_AVAILABILITY_CHANGED',details:{available:dto.available}}});
  return this.result({...s,u:{...s.u,riderOperation:op}},now);
 });}
 async location(i:Identity,dto:RiderLocationDto){return this.locked(async tx=>{
  const s=await this.self(tx,i),op=s.u.riderOperation,now=new Date();
  if(!op||(!op.available&&!op.currentMissionId))throw new ConflictException('Localisation désactivée hors service');
  if(!op.currentMissionId&&!this.readiness(s,now).canGoAvailable)throw new ConflictException('Rider non éligible');
  if(!/(Z|[+-]\d{2}:\d{2})$/.test(dto.observedAt))throw new BadRequestException('Fuseau horaire obligatoire');
  const observed=new Date(dto.observedAt);
  if(!observedTimeValid(observed,now,op.locationObservedAt))throw new BadRequestException('Position trop ancienne, future ou désordonnée');
  if(op.locationReceivedAt&&now.getTime()-op.locationReceivedAt.getTime()<LOCATION_MIN_INTERVAL_MS)throw new HttpException('Fréquence de localisation dépassée',429);
  const saved=await tx.riderOperation.update({where:{userId:i.userId},data:{lastLatitude:dto.latitude,lastLongitude:dto.longitude,lastAccuracy:dto.accuracy??null,locationObservedAt:observed,locationReceivedAt:now}});
  return {receivedAt:now,locationFresh:locationFresh(saved,now)};
 });}
 async lastLocation(actorId:string,id:string){return this.locked(async tx=>{
  const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});
  if(!actor||!can(actor,'riders.location.read'))throw new ForbiddenException();
  const s=await this.state(tx,id),op=s.u.riderOperation;
  if(!s.u.active||!op||(!op.available&&!op.currentMissionId)||op.lastLatitude===null||op.lastLongitude===null)return {location:null};
  await tx.accessAudit.create({data:{actorId,targetId:id,action:'RIDER_LOCATION_READ',details:{}}});
  return {location:{latitude:op.lastLatitude,longitude:op.lastLongitude,accuracy:op.lastAccuracy,observedAt:op.locationObservedAt,receivedAt:op.locationReceivedAt,fresh:locationFresh(op,new Date())}};
 });}
 async assertAssignableInTransaction(tx:Prisma.TransactionClient,id:string,zone:string,missionId?:string){
  await this.lock(tx);const s=await this.state(tx,id),op=s.u.riderOperation;
  const ready=riderReadiness({active:s.u.active,activated:s.activated,profileComplete:s.profileComplete,kycStatus:s.kyc.status,op:op&&missionId&&op.currentMissionId===missionId?{...op,currentMissionId:null}:op},new Date());
  if(!ready.assignable||!s.p||op?.zone!==zone||op.lastLatitude===null||op.lastLongitude===null||(missionId&&op.currentMissionId!==missionId))throw new ConflictException('Rider non éligible à cette affectation');
  return {riderId:id,zone,profileRevision:s.p.revision};
 }
}
