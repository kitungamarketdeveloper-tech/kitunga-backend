import { Inject,Injectable,UnauthorizedException,ForbiddenException,ConflictException,HttpException,ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG,type AuthConfig } from './auth.config';
import { digest,equalDigest,newSecret } from './auth.crypto';
import { AuthService } from './auth.service';
import { AuthRateLimit } from './rate-limit.service';
import { sessionContext } from './session.policy';
import { EmailSender } from './email.service';
import { adminEligible,adminScope,adminPasswordScope,adminRecoveryScope,adminSetupPurpose,adminCanRecoverMfa,newRecoveryCodes,findMatchingRecoveryHash,normalizeRecoveryCode,type AdminPurpose } from './admin-auth.policy';
import { acceptedTotpStep,base32,decryptTotp,encryptTotp,newTotpSecret } from './admin-totp';
import { recoveryState } from './market-auth.policy';
import type { AdminTicketDto,AdminResetDto,AdminActivationDto,AdminMfaDto,AdminMfaRecoveryDto,ProvisionAdminDto } from './admin-auth.dto';
const minutes=(n:number)=>new Date(Date.now()+n*60000);
const invalid=()=>new UnauthorizedException('Identifiants invalides ou expirés');
const locked=()=>new HttpException('Compte temporairement verrouillé',429);
@Injectable()
export class AdminAuthService {
 constructor(private readonly db:PrismaService,private readonly auth:AuthService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly email:EmailSender,private readonly limits:AuthRateLimit){}
 private hash(scope:string,value:string){return digest(this.cfg.pepper,scope,value);}
 private passwordHash(id:string,password:string){return argon2.hash(this.hash(adminPasswordScope(id),password),{type:argon2.argon2id});}
 private account(tx:Prisma.TransactionClient,email:string){return tx.adminIdentity.findUnique({where:{email},include:{user:true}});}
 private locked<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;return fn(tx);});}
 private async limit(scope:string,email:string,ip:string,max=10){await this.limits.check('admin:'+scope+':ip',ip,60,300);await this.limits.check('admin:'+scope+':email',email,max,300);}
 async provision(actorId:string,dto:ProvisionAdminDto){
  const {phone,email,firstName,lastName,reason}=dto,pinHash=await argon2.hash(newSecret(),{type:argon2.argon2id});
  return this.locked(async tx=>{
   const actor=await tx.user.findUnique({where:{id:actorId}});
   if(!actor?.active||actor.role!=='ADMIN'||!actor.superAdmin)throw new ForbiddenException();
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+phone},0))`;
   const existing=await tx.user.findUnique({where:{phone},include:{adminIdentity:true}});
   if(existing&&(existing.role!=='ADMIN'||!existing.active||existing.superAdmin||existing.adminIdentity))throw new ConflictException('Compte non éligible');
   if(await tx.adminIdentity.findUnique({where:{email}}))throw new ConflictException('Adresse déjà utilisée');
   const user=existing??await tx.user.create({data:{phone,pinHash,role:'ADMIN'}});
   await tx.user.update({where:{id:user.id},data:{pinHash,passwordHash:null}});
   await tx.adminIdentity.create({data:{userId:user.id,email,firstName,lastName}});
   await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId,targetId:user.id,action:'ADMIN_PROVISIONED',details:{reason}}});
   return {id:user.id,email,firstName,lastName,status:'PENDING_ACTIVATION'};
  });
 }
 async request(email:string,purpose:'ACTIVATION'|'RECOVERY',ip:string){
  await this.limit(purpose+':request',email,ip,3);
  if(!this.email.enabled())throw new ServiceUnavailableException('Email non configuré');
  const code=randomInt(0,1000000).toString().padStart(6,'0');
  const sent=await this.locked(async tx=>{
   const account=await this.account(tx,email);
   if(!account||!adminEligible(account,purpose))return null;
   const userId=account.userId,where={userId_purpose:{userId,purpose}},old=await tx.adminChallenge.findUnique({where});
   if(old?.lockedUntil&&old.lockedUntil>new Date())return null;
   const otpHash=this.hash(adminScope(userId,purpose,'otp'),code);
   const data={otpHash,expiresAt:minutes(5),attempts:old&&!old.lockedUntil?old.attempts:0,lockedUntil:null,ticketHash:null,ticketExpiresAt:null,setupEncrypted:null};
   await tx.adminChallenge.upsert({where,create:{userId,purpose,...data},update:data});return {userId,otpHash};
  });
  if(sent){try{await this.email.sendCode(email,code,purpose);}catch{await this.db.adminChallenge.updateMany({where:{userId:sent.userId,purpose,otpHash:sent.otpHash},data:{expiresAt:new Date()}});}}
  return {message:'Si le compte est éligible, un code sera envoyé'};
 }
 async verify(email:string,code:string,purpose:'ACTIVATION'|'RECOVERY',ip:string){
  await this.limit(purpose+':verify',email,ip);
  const ticket=newSecret();
  const result=await this.locked(async tx=>{
   const account=await this.account(tx,email);if(!account||!adminEligible(account,purpose))return 'invalid';
   const userId=account.userId,where={userId_purpose:{userId,purpose}},row=await tx.adminChallenge.findUnique({where});
   if(!row||!row.otpHash)return 'invalid';
   const state=recoveryState(row,new Date(),'otp');if(state!=='ok')return state;
   if(!equalDigest(row.otpHash,this.hash(adminScope(userId,purpose,'otp'),code))){
    const attempts=row.attempts+1;await tx.adminChallenge.update({where,data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});return attempts>=5?'locked':'invalid';
   }
   await tx.adminChallenge.update({where,data:{ticketHash:this.hash(adminScope(userId,purpose,'ticket'),ticket),ticketExpiresAt:minutes(5),expiresAt:new Date(),otpHash:null,attempts:0}});return 'ok';
  });
  if(result==='locked')throw locked();if(result!=='ok')throw invalid();return {ticket,expiresIn:300};
 }
 private async ticket(tx:Prisma.TransactionClient,userId:string,purpose:AdminPurpose,ticket:string){
  const row=await tx.adminChallenge.findUnique({where:{userId_purpose:{userId,purpose}}});
  if(!row||recoveryState(row,new Date(),'ticket')!=='ok'||!row.ticketHash||!equalDigest(row.ticketHash,this.hash(adminScope(userId,purpose,'ticket'),ticket)))throw invalid();
  return row;
 }
 async setup(dto:AdminTicketDto,ip:string){
  await this.limit('setup',dto.email,ip,5);
  return this.locked(async tx=>{
   const a=await this.account(tx,dto.email);const purpose=adminSetupPurpose(a);if(!a||!purpose)throw invalid();
   const row=await this.ticket(tx,a.userId,purpose,dto.ticket);
   const secret=row.setupEncrypted?decryptTotp(row.setupEncrypted,this.cfg.pepper,a.userId):newTotpSecret();
   if(!row.setupEncrypted)await tx.adminChallenge.update({where:{userId_purpose:{userId:a.userId,purpose}},data:{setupEncrypted:encryptTotp(secret,this.cfg.pepper,a.userId)}});
   const encoded=base32(secret);
   return {secret:encoded,uri:'otpauth://totp/'+encodeURIComponent('Kitunga Admin:'+a.email)+'?secret='+encoded+'&issuer='+encodeURIComponent('Kitunga Admin')+'&algorithm=SHA1&digits=6&period=30'};
  });
 }
 async activate(dto:AdminActivationDto,ip:string){
  await this.limit('activate',dto.email,ip,5);
  const candidate=await this.account(this.db,dto.email);const purpose=adminSetupPurpose(candidate);if(!candidate||!purpose)throw invalid();
  await this.ticket(this.db,candidate.userId,purpose,dto.ticket);
  const passwordHash=purpose==='ACTIVATION'?await this.passwordHash(candidate.userId,dto.password):null;
  const codes=newRecoveryCodes();
  const result=await this.locked(async tx=>{
   const a=await this.account(tx,dto.email);if(!a||a.userId!==candidate.userId||adminSetupPurpose(a)!==purpose)throw invalid();
   const row=await this.ticket(tx,a.userId,purpose,dto.ticket);if(!row.setupEncrypted)throw invalid();
   const step=acceptedTotpStep(decryptTotp(row.setupEncrypted,this.cfg.pepper,a.userId),dto.code,new Date(),null);
   if(step===null){const attempts=row.attempts+1;await tx.adminChallenge.update({where:{userId_purpose:{userId:a.userId,purpose}},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});return false;}
   if(purpose==='ACTIVATION'){
    if(!passwordHash)throw invalid();
    await tx.user.update({where:{id:a.userId},data:{passwordHash}});
    await tx.adminIdentity.update({where:{userId:a.userId},data:{activatedAt:new Date(),totpEncrypted:row.setupEncrypted,lastTotpStep:step}});
   }else{
    if(!a.user.passwordHash||!await argon2.verify(a.user.passwordHash,this.hash(adminPasswordScope(a.userId),dto.password)))return false;
    await tx.adminIdentity.update({where:{userId:a.userId},data:{totpEncrypted:row.setupEncrypted,lastTotpStep:step}});
   }
   await tx.adminRecoveryCode.deleteMany({where:{userId:a.userId,usedAt:null}});
   await tx.adminRecoveryCode.createMany({data:codes.map(code=>({userId:a.userId,codeHash:this.hash(adminRecoveryScope(a.userId),code)}))});
   await tx.adminChallenge.deleteMany({where:{userId:a.userId}});
   await tx.session.updateMany({where:{userId:a.userId,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId:a.userId,targetId:a.userId,action:purpose==='ACTIVATION'?'ADMIN_ACTIVATED':'ADMIN_MFA_REENROLLED',details:{mfa:'TOTP',recoveryCodes:codes.length}}});
   return true;
  });if(!result)throw invalid();
  return {recoveryCodes:codes};
 }
 async recoverMfa(dto:AdminMfaRecoveryDto,ip:string){
  await this.limit('mfa-recovery',dto.email,ip);
  const ticket=newSecret();
  const result=await this.locked(async tx=>{
   const a=await this.account(tx,dto.email);
   if(!a||!adminCanRecoverMfa(a)||!a.user.passwordHash)return 'invalid';
   if(!await argon2.verify(a.user.passwordHash,this.hash(adminPasswordScope(a.userId),dto.password)))return 'invalid';
   const unused=await tx.adminRecoveryCode.findMany({where:{userId:a.userId,usedAt:null}});
   const match=findMatchingRecoveryHash(unused.map(row=>row.codeHash),this.hash(adminRecoveryScope(a.userId),normalizeRecoveryCode(dto.code)));
   const consumed=match?unused.find(row=>row.codeHash===match):undefined;
   if(!consumed)return 'invalid';
   await tx.adminRecoveryCode.update({where:{id:consumed.id},data:{usedAt:new Date()}});
   await tx.adminIdentity.update({where:{userId:a.userId},data:{totpEncrypted:null,lastTotpStep:null}});
   await tx.adminChallenge.deleteMany({where:{userId:a.userId}});
   const purpose:'MFA_RESET'='MFA_RESET',data={otpHash:null,expiresAt:minutes(5),attempts:0,lockedUntil:null,ticketHash:this.hash(adminScope(a.userId,purpose,'ticket'),ticket),ticketExpiresAt:minutes(5),setupEncrypted:null};
   await tx.adminChallenge.create({data:{userId:a.userId,purpose,...data}});
   await tx.session.updateMany({where:{userId:a.userId,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId:a.userId,targetId:a.userId,action:'ADMIN_MFA_RECOVERY',details:{method:'RECOVERY_CODE'}}});
   return 'ok';
  });
  if(result!=='ok')throw invalid();return {ticket,expiresIn:300};
 }
 async login(email:string,password:string,ip:string,agent?:string){
  await this.limit('login',email,ip);
  const ticket=newSecret();
  const result=await this.locked(async tx=>{
   const previous=await tx.adminLoginAttempt.findUnique({where:{email}});
   const a=await this.account(tx,email);
   const event={role:'ADMIN' as const,stage:'PASSWORD' as const,identifier:email,userId:a?.user.role==='ADMIN'?a.userId:null,context:sessionContext(ip,agent)};
   if(previous?.lockedUntil&&previous.lockedUntil>new Date()){await this.auth.recordLogin(tx,{...event,outcome:'LOCKED'});return 'locked';}
   if(!a||!adminEligible(a,'LOGIN')||!a.user.passwordHash||!await argon2.verify(a.user.passwordHash,this.hash(adminPasswordScope(a.userId),password))){
    const attempts=(previous?.lockedUntil?0:previous?.attempts??0)+1,data={attempts,lockedUntil:attempts>=5?minutes(15):null};
    await tx.adminLoginAttempt.upsert({where:{email},create:{email,...data},update:data});
    await this.auth.recordLogin(tx,{...event,outcome:attempts>=5?'LOCKED':'FAILED'});
    if(a)await tx.accessAudit.create({data:{actorId:a.userId,targetId:a.userId,action:'ADMIN_LOGIN_FAILED',details:{stage:'PASSWORD'}}});
    return attempts>=5?'locked':'invalid';
   }
   const userId=a.userId,purpose='LOGIN',where={userId_purpose:{userId,purpose}},old=await tx.adminChallenge.findUnique({where});
   if(old?.lockedUntil&&old.lockedUntil>new Date()){await this.auth.recordLogin(tx,{...event,outcome:'LOCKED'});return 'locked';}
   await tx.adminLoginAttempt.deleteMany({where:{email}});
   const data={otpHash:null,expiresAt:minutes(5),attempts:old&&!old.lockedUntil?old.attempts:0,lockedUntil:null,ticketHash:this.hash(adminScope(userId,'LOGIN','ticket'),ticket),ticketExpiresAt:minutes(5),setupEncrypted:null};
   await tx.adminChallenge.upsert({where,create:{userId,purpose,...data},update:data});await this.auth.recordLogin(tx,{...event,outcome:'MFA_REQUIRED'});return 'ok';
  });
  if(result==='locked')throw locked();if(result!=='ok')throw invalid();return {mfaRequired:true,ticket,expiresIn:300};
 }
 async mfa(dto:AdminMfaDto,ip:string,agent?:string){
  await this.limit('mfa',dto.email,ip);
  const result=await this.locked(async tx=>{
   const a=await this.account(tx,dto.email);
   const event={role:'ADMIN' as const,stage:'MFA' as const,identifier:dto.email,userId:a?.user.role==='ADMIN'?a.userId:null,context:sessionContext(ip,agent)};
   if(!a||!adminEligible(a,'LOGIN')||!a.totpEncrypted){await this.auth.recordLogin(tx,{...event,outcome:'FAILED'});return null;}
   const row=await tx.adminChallenge.findUnique({where:{userId_purpose:{userId:a.userId,purpose:'LOGIN'}}});
   const state=row?recoveryState(row,new Date(),'ticket'):'invalid';
   if(!row||state!=='ok'||!row.ticketHash||!equalDigest(row.ticketHash,this.hash(adminScope(a.userId,'LOGIN','ticket'),dto.ticket))){await this.auth.recordLogin(tx,{...event,outcome:state==='locked'?'LOCKED':'FAILED'});return null;}
   const step=acceptedTotpStep(decryptTotp(a.totpEncrypted,this.cfg.pepper,a.userId),dto.code,new Date(),a.lastTotpStep);
   if(step===null){
    const attempts=row.attempts+1;await tx.adminChallenge.update({where:{userId_purpose:{userId:a.userId,purpose:'LOGIN'}},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
    await this.auth.recordLogin(tx,{...event,outcome:attempts>=5?'LOCKED':'FAILED'});
    await tx.accessAudit.create({data:{actorId:a.userId,targetId:a.userId,action:'ADMIN_LOGIN_FAILED',details:{stage:'MFA'}}});return null;
   }
   await tx.adminIdentity.update({where:{userId:a.userId},data:{lastTotpStep:step}});
   await tx.adminChallenge.delete({where:{userId_purpose:{userId:a.userId,purpose:'LOGIN'}}});
   await tx.accessAudit.create({data:{actorId:a.userId,targetId:a.userId,action:'ADMIN_LOGIN',details:{mfa:'TOTP'}}});
   return this.auth.createSession(tx,a.userId,new Date(),{role:'ADMIN',stage:'MFA',identifier:dto.email,context:sessionContext(ip,agent)});
  });
  if(!result)throw invalid();return this.auth.tokens(result);
 }
 async reset(dto:AdminResetDto,ip:string){
  await this.limit('reset',dto.email,ip,5);
  const candidate=await this.account(this.db,dto.email);if(!candidate||!adminEligible(candidate,'RECOVERY'))throw invalid();
  await this.ticket(this.db,candidate.userId,'RECOVERY',dto.ticket);
  const passwordHash=await this.passwordHash(candidate.userId,dto.password);
  await this.locked(async tx=>{
   const a=await this.account(tx,dto.email);if(!a||a.userId!==candidate.userId||!adminEligible(a,'RECOVERY'))throw invalid();
   await this.ticket(tx,a.userId,'RECOVERY',dto.ticket);
   await tx.user.update({where:{id:a.userId},data:{passwordHash}});
   await tx.adminChallenge.deleteMany({where:{userId:a.userId}});
   await tx.adminLoginAttempt.deleteMany({where:{email:a.email}});
   await tx.session.updateMany({where:{userId:a.userId,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId:a.userId,targetId:a.userId,action:'ADMIN_PASSWORD_RESET',details:{method:'EMAIL',mfaPreserved:true}}});
  });
 }
 async me(id:string){
  const a=await this.db.adminIdentity.findUnique({where:{userId:id},include:{user:{include:{permissions:true}}}});
  if(!a||!adminEligible(a,'LOGIN'))throw new ForbiddenException();
  return {id:a.userId,email:a.email,firstName:a.firstName,lastName:a.lastName,role:a.user.role,superAdmin:a.user.superAdmin,permissions:a.user.permissions.map(p=>p.permission),mfaEnabled:true};
 }
}
