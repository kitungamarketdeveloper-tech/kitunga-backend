import { BadRequestException,ConflictException,ForbiddenException,HttpException,Inject,Injectable,NotFoundException,ServiceUnavailableException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG,type AuthConfig } from '../auth/auth.config';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { SmsSender } from '../auth/sms.service';
import { digest,equalDigest,newOtp } from '../auth/auth.crypto';
import { farmerPasswordScope } from '../auth/farmer-auth.policy';
import { can } from '../roles/permissions';
import { StorageService } from '../media/storage.service';
import { payoutOtpScope } from './payout.policy';
import type { AuthRequest } from '../auth/auth.guard';
import type { PayoutRequestDto,PayoutConfirmDto,DestinationReviewDto,OperatorDto } from './payout.dto';
type Identity=AuthRequest['identity'];
const invalid=()=>new UnauthorizedException('Vérification invalide ou expirée');
const locked=()=>new HttpException('Trop de tentatives',429);
@Injectable()
export class PayoutService{
 constructor(private readonly db:PrismaService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly limits:AuthRateLimit,private readonly sms:SmsSender,private readonly storage:StorageService){}
 private async lock(tx:Prisma.TransactionClient){await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;}
 private async tx<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){return this.db.$transaction(async tx=>{await this.lock(tx);return fn(tx);});}
 private async farmer(tx:Prisma.TransactionClient,i:Identity,password?:string){
  if(i.role!=='FARMER')throw new ForbiddenException();
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+i.phone},0))`;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
  const u=await tx.user.findUnique({where:{id:i.userId}}),s=await tx.session.findUnique({where:{id:i.sessionId}});
  if(!u?.active||u.role!=='FARMER'||u.phone!==i.phone||!u.passwordHash||!s||s.userId!==u.id||s.revokedAt||s.expiresAt<=new Date())throw invalid();
  if(password!==undefined&&!await argon2.verify(u.passwordHash,digest(this.cfg.pepper,farmerPasswordScope(u.id),password)))throw invalid();
  return u;
 }
 private async compliant(tx:Prisma.TransactionClient,id:string){
  const p=await tx.partnerProfile.findUnique({where:{userId_role:{userId:id,role:'FARMER'}}});
  if(!p||!await tx.kycRequest.findFirst({where:{userId:id,role:'FARMER',revision:p.revision,status:'APPROVED',policyVersion:2}}))throw new ConflictException('KYC producteur courant requis');
  return p;
 }
 private async limit(i:Identity,ip:string,action:string,max:number){if(i.role!=='FARMER')throw new ForbiddenException();await this.limits.check('payout:'+action+':ip',ip,60,300);await this.limits.check('payout:'+action+':user',i.userId,max,300);}
 async operators(admin=false){
  const rows=await this.db.mobileMoneyOperator.findMany({where:admin?{}:{active:true},include:{logo:true},orderBy:[{position:'asc'},{code:'asc'}]});
  return Promise.all(rows.map(async r=>({code:r.code,name:r.name,active:r.active,position:r.position,logoId:r.logoId,logoUrl:r.logo?.status==='READY'&&r.logo.purpose==='OPERATOR_LOGO'?await this.storage.url(r.logo.bucket,r.logo.key,true):null,expiresIn:r.logo?.status==='READY'&&r.logo.purpose==='OPERATOR_LOGO'?60:null})));
 }
 async operator(i:Identity,code:string,dto:OperatorDto){return this.tx(async tx=>{
  const actor=await tx.user.findUnique({where:{id:i.userId},include:{permissions:true}}),s=await tx.session.findUnique({where:{id:i.sessionId}});
  if(!actor||!can(actor,'payment.operators.manage')||!s||s.userId!==actor.id||s.revokedAt||s.expiresAt<=new Date()||!s.mfaVerifiedAt)throw new ForbiddenException();
  const op=await tx.mobileMoneyOperator.findUnique({where:{code}});if(!op)throw new NotFoundException();
  if(dto.logoId&&!await tx.media.findFirst({where:{id:dto.logoId,ownerId:actor.id,purpose:'OPERATOR_LOGO',mime:'image/webp',status:'READY'}}))throw new BadRequestException('Logo non autorisé');
  const result=await tx.mobileMoneyOperator.update({where:{code},data:{logoId:dto.logoId,active:dto.active,position:dto.position}});
  if(dto.active===false){await tx.payoutChallenge.deleteMany({where:{operatorCode:code}});const users=await tx.payoutDestination.findMany({where:{operatorCode:code,status:{in:['PENDING','VERIFIED']}},select:{userId:true}});await tx.financialAuthorization.deleteMany({where:{userId:{in:users.map(u=>u.userId)},consumedAt:null}});}
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:code,action:'MOMO_OPERATOR_UPDATED',details:{code,logoId:result.logoId,active:result.active,position:result.position}}});return result;
 });}
 async own(i:Identity){return this.tx(async tx=>{await this.farmer(tx,i);const rows=await tx.payoutDestination.findMany({where:{userId:i.userId},include:{operator:{select:{active:true,name:true}}},orderBy:{createdAt:'desc'},take:50});return rows;});}
 async request(i:Identity,dto:PayoutRequestDto,ip:string){
  await this.limit(i,ip,'request',3);if(this.cfg.sms==='disabled')throw new ServiceUnavailableException('SMS non configuré');
  await this.limits.check('payout:destination',dto.phone,3,300);
  const id=randomUUID(),otp=newOtp(),otpHash=digest(this.cfg.pepper,payoutOtpScope(id,i.userId,i.sessionId,dto.phone,dto.operatorCode),otp);
  await this.tx(async tx=>{
   await this.farmer(tx,i,dto.password);const p=await this.compliant(tx,i.userId);
   if(!await tx.mobileMoneyOperator.findFirst({where:{code:dto.operatorCode,active:true}}))throw new BadRequestException('Opérateur indisponible');
   const old=await tx.payoutChallenge.findUnique({where:{userId:i.userId}});if(old?.lockedUntil&&old.lockedUntil>new Date())throw locked();
   const data={id,sessionId:i.sessionId,loginPhone:i.phone,operatorCode:dto.operatorCode,phone:dto.phone,holderName:dto.holderName,profileRevision:p.revision,otpHash,expiresAt:new Date(Date.now()+300000),attempts:old&&!old.lockedUntil?old.attempts:0,lockedUntil:null};
   await tx.payoutChallenge.upsert({where:{userId:i.userId},create:{userId:i.userId,...data},update:data});
  });
  try{await this.sms.sendOtp(dto.phone,otp);}catch{await this.db.payoutChallenge.updateMany({where:{userId:i.userId,id},data:{expiresAt:new Date()}});throw new ServiceUnavailableException('SMS indisponible');}
  return {challengeId:id,expiresIn:300};
 }
 async confirm(i:Identity,dto:PayoutConfirmDto,ip:string){
  await this.limit(i,ip,'confirm',10);
  const result=await this.tx(async tx=>{
   await this.farmer(tx,i,dto.password);const p=await this.compliant(tx,i.userId),r=await tx.payoutChallenge.findUnique({where:{userId:i.userId}});
   if(!r||r.id!==dto.challengeId||r.sessionId!==i.sessionId||r.loginPhone!==i.phone||r.profileRevision!==p.revision)return 'invalid';
   const now=new Date();if(r.lockedUntil&&r.lockedUntil>now)return 'locked';if(r.expiresAt<=now)return 'invalid';
   if(!equalDigest(r.otpHash,digest(this.cfg.pepper,payoutOtpScope(r.id,i.userId,i.sessionId,r.phone,r.operatorCode),dto.otp))){
    const attempts=r.attempts+1;await tx.payoutChallenge.update({where:{userId:i.userId},data:{attempts,lockedUntil:attempts>=5?new Date(Date.now()+900000):null}});return attempts>=5?'locked':'invalid';
   }
   if(!await tx.mobileMoneyOperator.findFirst({where:{code:r.operatorCode,active:true}}))throw new ConflictException('Opérateur indisponible');
   await tx.payoutDestination.updateMany({where:{userId:i.userId,status:{in:['PENDING','VERIFIED']}},data:{status:'REVOKED',reason:'Nouvelle destination soumise'}});
   const d=await tx.payoutDestination.create({data:{userId:i.userId,operatorCode:r.operatorCode,phone:r.phone,holderName:r.holderName,profileRevision:p.revision,phoneVerifiedAt:now,protectedUntil:new Date(Date.now()+86400000)}});
   await tx.payoutChallenge.delete({where:{userId:i.userId}});
   await tx.financialAuthorization.deleteMany({where:{userId:i.userId,consumedAt:null}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:i.userId,action:'PAYOUT_DESTINATION_SUBMITTED',details:{destinationId:d.id,operatorCode:d.operatorCode}}});return d;
  });if(result==='locked')throw locked();if(result==='invalid')throw invalid();return result;
 }
 async queue(status:string,page:number,limit:number){const where={status};const [items,total]=await this.db.$transaction([this.db.payoutDestination.findMany({where,orderBy:{createdAt:'desc'},skip:(page-1)*limit,take:limit}),this.db.payoutDestination.count({where})]);return {items,total,page,limit};}
 async review(actorId:string,id:string,dto:DestinationReviewDto){return this.tx(async tx=>{
  const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});if(!actor||!can(actor,'payouts.destination.review'))throw new ForbiddenException();
  const d=await tx.payoutDestination.findUnique({where:{id},include:{operator:true,user:{select:{active:true,role:true}}}});if(!d)throw new NotFoundException();
  if(dto.decision==='REVOKED'?d.status!=='VERIFIED'&&d.status!=='PENDING':d.status!=='PENDING')throw new ConflictException('Décision non autorisée');
  if(dto.decision==='VERIFIED'){
   if(!dto.holderVerified||!d.user.active||d.user.role!=='FARMER'||!d.operator.active)throw new BadRequestException('Contrôle du titulaire et compte actif requis');
   const p=await this.compliant(tx,d.userId);if(p.revision!==d.profileRevision)throw new ConflictException('Dossier obsolète');
  }
  const saved=await tx.payoutDestination.update({where:{id},data:{status:dto.decision,reviewedBy:actorId,reviewedAt:new Date(),reason:dto.reason}});
  await tx.financialAuthorization.deleteMany({where:{userId:d.userId,consumedAt:null}});
  await tx.accessAudit.create({data:{actorId,targetId:d.userId,action:'PAYOUT_DESTINATION_REVIEWED',details:{destinationId:id,decision:dto.decision}}});return saved;
 });}
}
