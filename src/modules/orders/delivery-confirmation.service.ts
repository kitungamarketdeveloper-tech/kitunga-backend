import { BadRequestException,ConflictException,ForbiddenException,HttpException,Inject,Injectable,NotFoundException,ServiceUnavailableException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type DeliveryOtpIssue } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { EscrowService } from '../escrow/escrow.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { AUTH_CONFIG,type AuthConfig } from '../auth/auth.config';
import { digest,equalDigest,newOtp } from '../auth/auth.crypto';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { sendTwilioOtp,twilioConfig } from '../auth/sms.service';
import { can } from '../roles/permissions';
import { ACTIVE_MISSION_STATES,ARRIVAL_RADIUS_METERS,ARRIVAL_MAX_ACCURACY_METERS } from './mission.policy';
import { OTP_MAX_ATTEMPTS,OTP_MAX_ISSUES,OTP_TTL_MS,OTP_RESEND_MS,otpAvailable,otpScope,wrongOutcome,recipientPhone,canResolveIncident } from './delivery-confirmation.policy';
import type { OtpRequestDto,OtpVerifyDto,IncidentDto,IncidentQuery } from './delivery-confirmation.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
type Scope='CUSTOMER'|'RIDER'|'FARMER'|'ADMIN';
const issueView=(r:DeliveryOtpIssue)=>({issueId:r.id,state:r.state,expiresAt:r.expiresAt,sentAt:r.sentAt});
@Injectable()
export class DeliveryConfirmationService{
 constructor(private readonly db:PrismaService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly limits:AuthRateLimit,private readonly escrow:EscrowService=new EscrowService(db,new LedgerService(db))){}
 private async locked<T>(i:Identity,scope:Scope,fn:(tx:Tx)=>Promise<T>,write=true){
  if(i.role!==scope)throw new ForbiddenException();
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true,riderIdentity:true}}}});
   if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==scope||s.user.phone!==i.phone)throw new UnauthorizedException();
   if(scope==='RIDER'&&(!s.user.riderIdentity?.activatedAt||!s.user.passwordHash))throw new UnauthorizedException();
   if(scope==='ADMIN'&&(!s.mfaVerifiedAt||!can(s.user,write?'missions.incidents.manage':'missions.read')))throw new ForbiddenException();
   return fn(tx);
  });
 }
 private async mission(tx:Tx,i:Identity,id:string,scope:Scope){
  const m=await tx.riderMission.findFirst({where:scope==='CUSTOMER'?{orderId:id,order:{checkout:{customerId:i.userId}},status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}}:scope==='FARMER'?{orderId:id,order:{farmerId:i.userId},status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}}:{id,...(scope==='RIDER'?{riderId:i.userId}:{})},include:{order:{include:{checkout:{select:{status:true,deliverySnapshot:true}},preparation:true}},currentOperation:true,rider:{select:{active:true,role:true}},incidents:{where:{resolvedAt:null},take:1}}});
  if(!m)throw new NotFoundException();return m;
 }
 private async checkOtp(tx:Tx,m:Awaited<ReturnType<DeliveryConfirmationService['mission']>>){
  if(m.status!=='AWAITING_OTP'||m.order.checkout.status!=='PAID_ESCROW'||m.order.preparation?.status!=='READY'||m.currentOperation?.userId!==m.riderId||!m.rider.active||m.rider.role!=='RIDER'||m.incidents.length)throw new ConflictException('Livraison non validable ou incident ouvert');
  const [p]=await tx.$queryRaw<{near:boolean}[]>`SELECT ST_DWithin(kitunga_geography(op."lastLongitude",op."lastLatitude"),kitunga_snapshot_geography(c."deliverySnapshot"),${ARRIVAL_RADIUS_METERS}::double precision,true) AS near FROM rider_operations op JOIN farmer_orders o ON o.id=${m.orderId} JOIN checkouts c ON c.id=o."checkoutId" WHERE op."userId"=${m.riderId} AND op."locationObservedAt">=CURRENT_TIMESTAMP-INTERVAL '5 minutes' AND op."locationObservedAt"<=CURRENT_TIMESTAMP+INTERVAL '15 seconds' AND op."locationReceivedAt">=CURRENT_TIMESTAMP-INTERVAL '5 minutes' AND op."lastAccuracy" BETWEEN 0 AND ${ARRIVAL_MAX_ACCURACY_METERS}`;
  if(!p?.near)throw new ConflictException('Position GPS récente et précise à destination requise');
 }
 private wrong(tx:Tx,id:string){return tx.deliveryOtpAttempt.count({where:{missionId:id,outcome:'WRONG'}});}
 async status(i:Identity,id:string,scope:'CUSTOMER'|'RIDER'){
  return this.locked(i,scope,async tx=>{
   const m=await this.mission(tx,i,id,scope),issue=await tx.deliveryOtpIssue.findFirst({where:{missionId:m.id},orderBy:[{createdAt:'desc'},{id:'desc'}]});
   const wrong=await this.wrong(tx,m.id),proof=await tx.deliveryProof.findUnique({where:{missionId:m.id}});
   return {missionReference:m.reference,status:m.status,issue:issue?issueView(issue):null,remainingAttempts:Math.max(0,OTP_MAX_ATTEMPTS-wrong),incidentOpen:!!m.incidents.length,verifiedAt:proof?.verifiedAt??null};
  },false);
 }
 async request(i:Identity,id:string,d:OtpRequestDto,scope:'CUSTOMER'|'RIDER'){
  await this.limits.check('delivery-otp-request',i.userId,6,300);
  if(this.cfg.sms==='disabled')throw new ServiceUnavailableException('SMS non configuré');
  const code=newOtp();
  const result=await this.locked(i,scope,async tx=>{
   const m=await this.mission(tx,i,id,scope);
   const prior=await tx.deliveryOtpIssue.findUnique({where:{actorId_requestId:{actorId:i.userId,requestId:d.requestId}}});
   if(prior){if(prior.missionId!==m.id)throw new ConflictException('Référence SMS déjà utilisée');return {issue:prior,phone:null,reference:m.reference};}
   await this.checkOtp(tx,m);
   if(await this.wrong(tx,m.id)>=OTP_MAX_ATTEMPTS)throw new ConflictException('Validation OTP bloquée');
   const phone=recipientPhone(m.order.checkout.deliverySnapshot);if(!phone)throw new ConflictException('Téléphone du destinataire invalide');
   const issues=await tx.deliveryOtpIssue.findMany({where:{missionId:m.id},orderBy:[{createdAt:'desc'},{id:'desc'}],take:OTP_MAX_ISSUES});
   if(issues.length>=OTP_MAX_ISSUES)throw new ConflictException('Limite des envois OTP atteinte');
   if(issues[0]&&Date.now()-issues[0].createdAt.getTime()<OTP_RESEND_MS)throw new HttpException('Attendre avant un nouvel envoi',429);
   await tx.deliveryOtpIssue.updateMany({where:{missionId:m.id,state:{in:['SENDING','SENT']}},data:{state:'INVALIDATED',otpHash:null}});
   const issueId=randomUUID(),issue=await tx.deliveryOtpIssue.create({data:{id:issueId,missionId:m.id,actorId:i.userId,requestId:d.requestId,state:'SENDING',otpHash:digest(this.cfg.pepper,otpScope(m.id,issueId),code),expiresAt:new Date(Date.now()+OTP_TTL_MS)}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:m.id,action:'DELIVERY_OTP_REQUESTED',details:{issueId}}});
   return {issue,phone,reference:m.reference};
  });
  if(!result.phone)return issueView(result.issue);
  let sent=false;
  try{
   await this.limits.check('sms:destination',result.phone,6,300);await this.limits.check('sms:global','twilio',200,60);
   if(this.cfg.sms==='twilio')await sendTwilioOtp(twilioConfig(process.env),result.phone,code,result.reference);
   else if(this.cfg.sms!=='mock'||process.env.NODE_ENV==='production')throw new Error('SMS disabled');
   sent=true;
  }catch{/* Never retry a possibly accepted upstream SMS automatically. */}
  const finished=await this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   const row=await tx.deliveryOtpIssue.findUniqueOrThrow({where:{id:result.issue.id}});
   if(row.state!=='SENDING')return row;
   const valid=sent&&row.expiresAt>new Date();
   const saved=await tx.deliveryOtpIssue.update({where:{id:row.id},data:valid?{state:'SENT',sentAt:new Date()}:{state:'FAILED',otpHash:null}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:row.missionId,action:valid?'DELIVERY_OTP_SMS_ACCEPTED':'DELIVERY_OTP_SMS_FAILED',details:{issueId:row.id}}});
   return saved;
  });
  if(finished.state!=='SENT')throw new ServiceUnavailableException('Envoi OTP indisponible ou invalidé');
  return issueView(finished);
 }
 async verify(i:Identity,id:string,d:OtpVerifyDto){
  await this.limits.check('delivery-otp-verify',i.userId,12,300);
  const result=await this.locked(i,'RIDER',async tx=>{
   const m=await this.mission(tx,i,id,'RIDER');
   const prior=await tx.deliveryOtpAttempt.findUnique({where:{actorId_requestId:{actorId:i.userId,requestId:d.requestId}}});
   if(prior){
    if(prior.missionId!==id||prior.issueId!==d.issueId)throw new ConflictException('Référence de validation déjà utilisée');
    return {verified:prior.outcome==='SUCCESS',status:m.status,remainingAttempts:Math.max(0,OTP_MAX_ATTEMPTS-await this.wrong(tx,id)),replayed:true};
   }
   await this.checkOtp(tx,m);
   if(m.revision!==d.expectedRevision||m.revision>=2000000000)throw new ConflictException('Révision de mission obsolète');
   const issue=await tx.deliveryOtpIssue.findFirst({where:{id:d.issueId,missionId:id}});
   const wrong=await this.wrong(tx,id);
   if(!otpAvailable(issue,new Date(),wrong)||!issue?.otpHash)throw new ConflictException('Code expiré ou indisponible');
   const match=equalDigest(issue.otpHash,digest(this.cfg.pepper,otpScope(id,issue.id),d.code));
   const attempt=await tx.deliveryOtpAttempt.create({data:{missionId:id,issueId:issue.id,actorId:i.userId,requestId:d.requestId,outcome:match?'SUCCESS':'WRONG'}});
   if(!match){
    const outcome=wrongOutcome(wrong);
    if(outcome.locked){
     await tx.deliveryOtpIssue.update({where:{id:issue.id},data:{state:'LOCKED',otpHash:null}});
     await tx.missionIncident.create({data:{missionId:id,actorId:i.userId,requestId:randomUUID(),kind:'OTP_LOCKED',reason:'Cinq tentatives OTP incorrectes'}});
     await this.escrow.holdOtpLockInTransaction(tx,id);
    }
    await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:outcome.locked?'DELIVERY_OTP_LOCKED':'DELIVERY_OTP_WRONG',details:{attemptId:attempt.id,remainingAttempts:outcome.remaining}}});
    return {verified:false,status:m.status,remainingAttempts:outcome.remaining,replayed:false};
   }
   await tx.deliveryOtpIssue.update({where:{id:issue.id},data:{state:'USED',otpHash:null}});
   const proof=await tx.deliveryProof.create({data:{missionId:id,attemptId:attempt.id,verifiedBy:i.userId}});
   const saved=await tx.riderMission.update({where:{id},data:{status:'DELIVERED',closedAt:proof.verifiedAt,revision:{increment:1}}});
   const changed=await tx.riderOperation.updateMany({where:{userId:i.userId,currentMissionId:id},data:{currentMissionId:null,available:false,availabilityChangedAt:proof.verifiedAt,lastLatitude:null,lastLongitude:null,lastAccuracy:null,locationObservedAt:null,locationReceivedAt:null}});
   if(changed.count!==1)throw new ConflictException('Occupation Rider incohérente');
   await tx.missionEvent.create({data:{missionId:id,actorId:i.userId,requestId:d.requestId,action:'CONFIRM_DELIVERY',revision:saved.revision}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'DELIVERY_CONFIRMED',details:{attemptId:attempt.id,orderId:m.orderId}}});
   await this.escrow.releaseInTransaction(tx,id);
   return {verified:true,status:saved.status,remainingAttempts:Math.max(0,OTP_MAX_ATTEMPTS-wrong),replayed:false};
  });
  return result;
 }
 async report(i:Identity,id:string,d:IncidentDto,scope:'CUSTOMER'|'RIDER'|'FARMER'){
  await this.limits.check('mission-incident-report',i.userId,10,300);
  return this.locked(i,scope,async tx=>{
   const m=await this.mission(tx,i,id,scope),reason=d.reason.trim();
   if(reason.length<5||reason.length>500)throw new BadRequestException('Motif invalide');
   const prior=await tx.missionIncident.findUnique({where:{actorId_requestId:{actorId:i.userId,requestId:d.requestId}}});
   if(prior){if(prior.missionId!==m.id||prior.kind!==d.kind||prior.reason!==reason)throw new ConflictException('Référence incident déjà utilisée');return prior;}
   if(!ACTIVE_MISSION_STATES.includes(m.status)||m.order.checkout.status!=='PAID_ESCROW'||m.incidents.length)throw new ConflictException('Mission indisponible ou incident déjà ouvert');
   const incident=await tx.missionIncident.create({data:{missionId:m.id,actorId:i.userId,requestId:d.requestId,kind:d.kind,reason}});
   await tx.deliveryOtpIssue.updateMany({where:{missionId:m.id,state:{in:['SENDING','SENT']}},data:{state:'INVALIDATED',otpHash:null}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:m.id,action:'MISSION_INCIDENT_REPORTED',details:{incidentId:incident.id,kind:incident.kind}}});
   return incident;
  });
 }
 async list(i:Identity,q:IncidentQuery){
  return this.locked(i,'ADMIN',async tx=>{
   const where:Prisma.MissionIncidentWhereInput=q.status==='OPEN'?{resolvedAt:null}:q.status==='RESOLVED'?{resolvedAt:{not:null}}:{};
   const [items,total]=await Promise.all([tx.missionIncident.findMany({where,include:{mission:{select:{reference:true,status:true,orderId:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.missionIncident.count({where})]);
   return {items,total,page:q.page,limit:q.limit};
  },false);
 }
 resolve(i:Identity,id:string,raw:string){
  return this.locked(i,'ADMIN',async tx=>{
   const reason=raw.trim();if(reason.length<5||reason.length>500)throw new BadRequestException('Motif invalide');
   const incident=await tx.missionIncident.findUnique({where:{id}});if(!incident)throw new NotFoundException();
   if(incident.resolvedAt){if(incident.resolvedBy===i.userId&&incident.resolution===reason)return incident;throw new ConflictException('Incident déjà résolu');}
   if(!canResolveIncident(incident.kind))throw new ConflictException('Blocage OTP : instruction du litige nécessaire');
   const saved=await tx.missionIncident.update({where:{id},data:{resolvedAt:new Date(),resolvedBy:i.userId,resolution:reason}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:incident.missionId,action:'MISSION_INCIDENT_RESOLVED',details:{incidentId:id}}});
   return saved;
  });
 }
}
