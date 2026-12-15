import { Inject,Injectable,UnauthorizedException,ForbiddenException,ConflictException,BadRequestException,HttpException,ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG,type AuthConfig } from './auth.config';
import { digest,equalDigest,newOtp } from './auth.crypto';
import { AuthRateLimit } from './rate-limit.service';
import { SmsSender } from './sms.service';
import { farmerPasswordScope } from './farmer-auth.policy';
import { riderPasswordScope,riderEligible } from './rider-auth.policy';
import { adminPasswordScope,adminEligible } from './admin-auth.policy';
import { acceptedTotpStep,decryptTotp } from './admin-totp';
import { phoneChangeAllowed,phoneChangeState,phoneChangeScope,validCredential } from './account-security.policy';
import type { AuthRequest } from './auth.guard';
import type { RequestPhoneChangeDto,ConfirmPhoneChangeDto,ChangeCredentialDto } from './account-security.dto';
type Identity=AuthRequest['identity'];
const minutes=(n:number)=>new Date(Date.now()+n*60000);
const invalid=()=>new UnauthorizedException('Vérification invalide ou expirée');
const locked=()=>new HttpException('Trop de tentatives, réessayez ultérieurement',429);
@Injectable()
export class AccountSecurityService {
 constructor(private readonly db:PrismaService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly sms:SmsSender,private readonly limits:AuthRateLimit){}
 private hash(scope:string,value:string){return digest(this.cfg.pepper,scope,value);}
 private scope(role:string,id:string,phone:string){
  switch(role){case 'CUSTOMER':return 'pin:'+phone;case 'FARMER':return farmerPasswordScope(id);case 'RIDER':return riderPasswordScope(id);case 'ADMIN':return adminPasswordScope(id);default:throw new ForbiddenException();}
 }
 private async limit(action:string,identity:Identity,ip:string,max=5){
  await this.limits.check('account:'+action+':ip',ip,60,300);
  await this.limits.check('account:'+action+':user',identity.userId,max,300);
 }
 private async transaction<T>(identity:Identity,additionalPhone:string|undefined,fn:(tx:Prisma.TransactionClient)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   for(const phone of [...new Set([identity.phone,...(additionalPhone?[additionalPhone]:[])])].sort()){
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+phone},0))`;
   }
   // Serialize against refresh and logout of the authorizing session.
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+identity.sessionId},0))`;
   return fn(tx);
  });
 }
 private async account(tx:Prisma.TransactionClient,identity:Identity){
  const [user,session]=await Promise.all([
   tx.user.findUnique({where:{id:identity.userId},include:{riderIdentity:true,adminIdentity:true}}),
   tx.session.findUnique({where:{id:identity.sessionId}})
  ]);
  if(!user||!user.active||user.role!==identity.role||user.phone!==identity.phone||!session||session.userId!==user.id||session.revokedAt||session.expiresAt<=new Date())throw invalid();
  if(user.role==='RIDER'&&!riderEligible(user,'RECOVERY'))throw invalid();
  if(user.role==='ADMIN'&&(!session.mfaVerifiedAt||!user.adminIdentity||!adminEligible({...user.adminIdentity,user},'LOGIN')))throw invalid();
  return user;
 }
 private async verifySecret(user:{id:string;role:string;phone:string;pinHash:string;passwordHash:string|null},secret:string){
  const stored=user.role==='CUSTOMER'?user.pinHash:user.passwordHash;
  if(!validCredential(user.role,secret)||!stored||!await argon2.verify(stored,this.hash(this.scope(user.role,user.id,user.phone),secret)))throw invalid();
 }
 private async clearChallenges(tx:Prisma.TransactionClient,id:string,phones:string[]){
  await tx.enrollment.deleteMany({where:{phone:{in:phones}}});
  await tx.pinRecovery.deleteMany({where:{OR:[{userId:id},{phone:{in:phones}}]}});
  await tx.farmerChallenge.deleteMany({where:{OR:[{userId:id},{phone:{in:phones}}]}});
  await tx.riderChallenge.deleteMany({where:{OR:[{userId:id},{phone:{in:phones}}]}});
  await tx.adminChallenge.deleteMany({where:{userId:id}});
  await tx.phoneChange.deleteMany({where:{userId:id}});
  await tx.payoutChallenge.deleteMany({where:{userId:id}});
  await tx.financialPinChallenge.deleteMany({where:{userId:id}});
  await tx.financialAuthorization.deleteMany({where:{userId:id,consumedAt:null}});
  await tx.financialPin.updateMany({where:{userId:id},data:{protectedUntil:new Date(Date.now()+86400000)}});
  await tx.pinAttempt.deleteMany({where:{phone:{in:phones}}});
  await tx.farmerLoginAttempt.deleteMany({where:{phone:{in:phones}}});
  await tx.riderLoginAttempt.deleteMany({where:{phone:{in:phones}}});
 }
 private async revoke(tx:Prisma.TransactionClient,id:string){
  await tx.session.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});
 }
 async requestPhone(identity:Identity,dto:RequestPhoneChangeDto,ip:string){
  if(!phoneChangeAllowed(identity.role))throw new ForbiddenException('Changement de numéro réservé aux comptes Market et Farmer');
  if(dto.newPhone===identity.phone)throw new BadRequestException('Numéro inchangé');
  await this.limit('phone-request',identity,ip,3);
  await this.limits.check('account:phone-destination',dto.newPhone,3,300);
  if(this.cfg.sms==='disabled')throw new ServiceUnavailableException('SMS non configuré');
  const id=randomUUID(),oldCode=newOtp();let newCode=newOtp();while(newCode===oldCode)newCode=newOtp();
  const oldOtpHash=this.hash(phoneChangeScope(id,'old',identity.phone),oldCode),newOtpHash=this.hash(phoneChangeScope(id,'new',dto.newPhone),newCode);
  await this.transaction(identity,dto.newPhone,async tx=>{
   const user=await this.account(tx,identity);await this.verifySecret(user,dto.currentSecret);
   if(await tx.user.findUnique({where:{phone:dto.newPhone}}))throw new ConflictException('Numéro indisponible');
   const prior=await tx.phoneChange.findUnique({where:{userId:user.id}});
   if(prior?.lockedUntil&&prior.lockedUntil>new Date())throw locked();
   const data={id,sessionId:identity.sessionId,oldPhone:user.phone,newPhone:dto.newPhone,oldOtpHash,newOtpHash,expiresAt:minutes(5),attempts:prior&&!prior.lockedUntil?prior.attempts:0,lockedUntil:null};
   await tx.phoneChange.upsert({where:{userId:user.id},create:{userId:user.id,...data},update:data});
  });
  try{await this.sms.sendOtp(identity.phone,oldCode);await this.sms.sendOtp(dto.newPhone,newCode);}
  catch{await this.db.phoneChange.updateMany({where:{userId:identity.userId,id},data:{expiresAt:new Date()}});throw new ServiceUnavailableException('Vérification SMS indisponible');}
  return {changeId:id,expiresIn:300};
 }
 async confirmPhone(identity:Identity,dto:ConfirmPhoneChangeDto,ip:string){
  if(!phoneChangeAllowed(identity.role))throw new ForbiddenException();
  if(dto.newPhone===identity.phone)throw new BadRequestException('Numéro inchangé');
  await this.limit('phone-confirm',identity,ip,10);
  const result=await this.transaction(identity,dto.newPhone,async tx=>{
   const user=await this.account(tx,identity);await this.verifySecret(user,dto.currentSecret);
   const row=await tx.phoneChange.findUnique({where:{userId:user.id}});
   if(!row)return 'invalid';
   const state=phoneChangeState(row,{id:dto.changeId,sessionId:identity.sessionId,oldPhone:user.phone,newPhone:dto.newPhone},new Date());
   if(state!=='ok')return state;
   const oldOk=equalDigest(row.oldOtpHash,this.hash(phoneChangeScope(row.id,'old',user.phone),dto.oldCode));
   const newOk=equalDigest(row.newOtpHash,this.hash(phoneChangeScope(row.id,'new',dto.newPhone),dto.newCode));
   if(!oldOk||!newOk){
    const attempts=row.attempts+1;
    await tx.phoneChange.update({where:{userId:user.id},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
    return attempts>=5?'locked':'invalid';
   }
   if(await tx.user.findUnique({where:{phone:dto.newPhone}}))throw new ConflictException('Numéro indisponible');
   // The Market PIN is bound to the phone; password scopes are bound to user ID.
   const pinHash=user.role==='CUSTOMER'?await argon2.hash(this.hash(this.scope(user.role,user.id,dto.newPhone),dto.currentSecret),{type:argon2.argon2id}):undefined;
   await tx.user.update({where:{id:user.id},data:{phone:dto.newPhone,pinHash}});
   await this.clearChallenges(tx,user.id,[user.phone,dto.newPhone]);
   await this.revoke(tx,user.id);
   // Avoid placing complete phone numbers into the immutable audit log.
   await tx.accessAudit.create({data:{actorId:user.id,targetId:user.id,action:'ACCOUNT_PHONE_CHANGED',details:{method:'DUAL_SMS',oldSuffix:user.phone.slice(-4),newSuffix:dto.newPhone.slice(-4)}}});
   return 'ok';
  });
  if(result==='locked')throw locked();if(result!=='ok')throw invalid();
 }
 async changeCredential(identity:Identity,dto:ChangeCredentialDto,ip:string){
  await this.limit('credential-change',identity,ip,5);
  if(!validCredential(identity.role,dto.newSecret)||dto.newSecret===dto.currentSecret)throw new BadRequestException('Nouveau secret invalide ou inchangé');
  if(identity.role==='ADMIN'?!dto.mfaCode:!!dto.mfaCode)throw new BadRequestException('Code MFA requis uniquement pour Admin');
  await this.transaction(identity,undefined,async tx=>{
   const user=await this.account(tx,identity);await this.verifySecret(user,dto.currentSecret);
   if(user.role==='ADMIN'){
    const a=user.adminIdentity;if(!a?.totpEncrypted||!dto.mfaCode)throw invalid();
    const step=acceptedTotpStep(decryptTotp(a.totpEncrypted,this.cfg.pepper,user.id),dto.mfaCode,new Date(),a.lastTotpStep);
    if(step===null)throw invalid();
    await tx.adminIdentity.update({where:{userId:user.id},data:{lastTotpStep:step}});
    await tx.adminLoginAttempt.deleteMany({where:{email:a.email}});
   }
   const hash=await argon2.hash(this.hash(this.scope(user.role,user.id,user.phone),dto.newSecret),{type:argon2.argon2id});
   await tx.user.update({where:{id:user.id},data:user.role==='CUSTOMER'?{pinHash:hash}:{passwordHash:hash}});
   await this.clearChallenges(tx,user.id,[user.phone]);
   await this.revoke(tx,user.id);
   await tx.accessAudit.create({data:{actorId:user.id,targetId:user.id,action:'ACCOUNT_CREDENTIAL_CHANGED',details:{role:user.role,mfa:user.role==='ADMIN'}}});
  });
 }
}
