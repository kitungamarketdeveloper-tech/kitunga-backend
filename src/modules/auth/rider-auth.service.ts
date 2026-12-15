import { Inject, Injectable, UnauthorizedException, ConflictException, HttpException, ServiceUnavailableException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG, type AuthConfig } from './auth.config';
import { digest,equalDigest,newOtp,newSecret } from './auth.crypto';
import { AuthService } from './auth.service';
import { SmsSender } from './sms.service';
import { AuthRateLimit } from './rate-limit.service';
import { sessionContext } from './session.policy';
import { recoveryState } from './market-auth.policy';
import { can } from '../roles/permissions';
import { riderEligible,riderScopes,riderPasswordScope,type RiderPurpose } from './rider-auth.policy';
import type { ProvisionRiderDto,RiderTicketDto } from './rider-auth.dto';
const minutes=(n:number)=>new Date(Date.now()+n*60000);
const invalid=()=>new UnauthorizedException('Identifiants invalides ou expirés');
const locked=()=>new HttpException('Compte temporairement verrouillé',429);
@Injectable()
export class RiderAuthService {
 constructor(private readonly db:PrismaService,private readonly auth:AuthService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly sms:SmsSender,private readonly limits:AuthRateLimit){}
 private hash(scope:string,value:string){return digest(this.cfg.pepper,scope,value);}
 private async lock(tx:Prisma.TransactionClient,phone:string){await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+phone},0))`;}
 private async limit(scope:string,phone:string,ip:string,max=10){await this.limits.check('rider:'+scope+':ip',ip,100,300);await this.limits.check('rider:'+scope+':phone',phone,max,300);}
 private account(tx:Prisma.TransactionClient,phone:string){return tx.user.findUnique({where:{phone},include:{riderIdentity:true}});}
 private passwordHash(id:string,password:string){return argon2.hash(this.hash(riderPasswordScope(id),password),{type:argon2.argon2id});}
 async provision(actorId:string,dto:ProvisionRiderDto){
  const {phone,firstName,lastName,employeeCode,reason}=dto;
  const pinHash=await argon2.hash(newSecret(),{type:argon2.argon2id});
  return this.db.$transaction(async tx=>{
   // Match the global admin/phone lock order used by account mutations.
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});
   if(!actor||!can(actor,'riders.provision'))throw new ForbiddenException();
   await this.lock(tx,phone);
   const existing=await this.account(tx,phone);
   if(existing&&(existing.role!=='RIDER'||!existing.active||existing.riderIdentity))throw new ConflictException('Numéro déjà utilisé ou compte non éligible');
   if(await tx.riderIdentity.findUnique({where:{employeeCode}}))throw new ConflictException('Matricule déjà utilisé');
   const user=existing??await tx.user.create({data:{phone,pinHash,role:'RIDER'}});
   await tx.user.update({where:{id:user.id},data:{passwordHash:null,pinHash}});
   const identity=await tx.riderIdentity.create({data:{userId:user.id,firstName,lastName,employeeCode,provisionedBy:actorId}});
   await tx.enrollment.deleteMany({where:{phone}});
   await tx.farmerChallenge.deleteMany({where:{phone}});
   await tx.pinRecovery.deleteMany({where:{phone}});
   await tx.riderChallenge.deleteMany({where:{phone}});
   await tx.riderLoginAttempt.deleteMany({where:{phone}});
   await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId,targetId:user.id,action:'RIDER_PROVISIONED',details:{employeeCode,reason,legacyAccount:!!existing}}});
   return {id:user.id,phone,role:'RIDER',firstName,lastName,employeeCode,activatedAt:identity.activatedAt,status:'PENDING_ACTIVATION'};
  });
 }
 async request(phone:string,purpose:RiderPurpose,ip:string){
  await this.limit(purpose+':request',phone,ip,3);
  if(this.cfg.sms==='disabled')throw new ServiceUnavailableException('SMS non configuré');
  const otp=newOtp(),otpHash=this.hash(riderScopes(phone,purpose).otp,otp),where={phone_purpose:{phone,purpose}};
  const sent=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   const user=await this.account(tx,phone);
   if(!user||!riderEligible(user,purpose))return false;
   const old=await tx.riderChallenge.findUnique({where});
   if(old?.lockedUntil&&old.lockedUntil>new Date())return false;
   const data={userId:user.id,otpHash,expiresAt:minutes(5),attempts:old&&old.userId===user.id&&!old.lockedUntil?old.attempts:0,lockedUntil:null,ticketHash:null,ticketExpiresAt:null};
   await tx.riderChallenge.upsert({where,create:{phone,purpose,...data},update:data});return true;
  });
  if(sent){try{await this.sms.sendOtp(phone,otp);}catch{await this.db.riderChallenge.updateMany({where:{phone,purpose,otpHash},data:{expiresAt:new Date()}});}}
  return {message:'Si le compte est éligible, un code sera envoyé'};
 }
 async verify(phone:string,otp:string,purpose:RiderPurpose,ip:string){
  await this.limit(purpose+':verify',phone,ip);
  const ticket=newSecret(),scope=riderScopes(phone,purpose),where={phone_purpose:{phone,purpose}};
  const result=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   const user=await this.account(tx,phone),row=await tx.riderChallenge.findUnique({where});
   if(!user||!row||row.userId!==user.id||!riderEligible(user,purpose))return 'invalid';
   const state=recoveryState(row,new Date(),'otp');if(state!=='ok')return state;
   if(!equalDigest(row.otpHash,this.hash(scope.otp,otp))){
    const attempts=row.attempts+1;await tx.riderChallenge.update({where,data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
    return attempts>=5?'locked':'invalid';
   }
   await tx.riderChallenge.update({where,data:{ticketHash:this.hash(scope.ticket,ticket),ticketExpiresAt:minutes(5),expiresAt:new Date()}});return 'ok';
  });
  if(result==='locked')throw locked();if(result!=='ok')throw invalid();return {ticket,expiresIn:300};
 }
 private async ticket(tx:Prisma.TransactionClient,phone:string,purpose:RiderPurpose,ticket:string,userId:string){
  const row=await tx.riderChallenge.findUnique({where:{phone_purpose:{phone,purpose}}});
  if(!row||row.userId!==userId||recoveryState(row,new Date(),'ticket')!=='ok'||!row.ticketHash||!equalDigest(row.ticketHash,this.hash(riderScopes(phone,purpose).ticket,ticket)))throw invalid();
 }
 async setPassword(dto:RiderTicketDto,purpose:RiderPurpose,ip:string){
  const {phone,password,ticket}=dto;await this.limit(purpose+':reset',phone,ip,5);
  const candidate=await this.account(this.db,phone);
  if(!candidate||!riderEligible(candidate,purpose))throw invalid();
  await this.ticket(this.db,phone,purpose,ticket,candidate.id);
  const passwordHash=await this.passwordHash(candidate.id,password);
  await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);const user=await this.account(tx,phone);
   if(!user||user.id!==candidate.id||!riderEligible(user,purpose))throw invalid();
   await this.ticket(tx,phone,purpose,ticket,user.id);
   await tx.user.update({where:{id:user.id},data:{passwordHash}});
   if(purpose==='ACTIVATION')await tx.riderIdentity.update({where:{userId:user.id},data:{activatedAt:new Date()}});
   await tx.riderChallenge.deleteMany({where:{phone}});
   await tx.riderLoginAttempt.deleteMany({where:{phone}});
   await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId:user.id,targetId:user.id,action:purpose==='ACTIVATION'?'RIDER_ACTIVATED':'RIDER_PASSWORD_RESET',details:{method:'SMS'}}});
  });
 }
 async login(phone:string,password:string,ip:string,agent?:string){
  await this.limit('login',phone,ip);
  const result=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);const previous=await tx.riderLoginAttempt.findUnique({where:{phone}});
   const user=await this.account(tx,phone);
   const event={role:'RIDER' as const,stage:'PASSWORD' as const,identifier:phone,userId:user?.role==='RIDER'?user.id:null,context:sessionContext(ip,agent)};
   if(previous?.lockedUntil&&previous.lockedUntil>new Date()){await this.auth.recordLogin(tx,{...event,outcome:'LOCKED'});return 'locked' as const;}
   if(!user||!riderEligible(user,'RECOVERY')||!user.passwordHash||!await argon2.verify(user.passwordHash,this.hash(riderPasswordScope(user.id),password))){
    const attempts=(previous?.lockedUntil?0:previous?.attempts??0)+1,data={attempts,lockedUntil:attempts>=5?minutes(15):null};
    await tx.riderLoginAttempt.upsert({where:{phone},create:{phone,...data},update:data});
    await this.auth.recordLogin(tx,{...event,outcome:attempts>=5?'LOCKED':'FAILED'});return attempts>=5?'locked' as const:'invalid' as const;
   }
   await tx.riderLoginAttempt.deleteMany({where:{phone}});return this.auth.createSession(tx,user.id,undefined,{role:'RIDER',stage:'PASSWORD',identifier:phone,context:sessionContext(ip,agent)});
  });
  if(result==='locked')throw locked();if(result==='invalid')throw invalid();return this.auth.tokens(result);
 }
 async me(id:string){
  const user=await this.db.user.findUnique({where:{id},include:{riderIdentity:true}});
  if(!user||!riderEligible(user,'RECOVERY')||!user.riderIdentity)throw new ForbiddenException();
  const {firstName,lastName,employeeCode,activatedAt}=user.riderIdentity;
  return {id:user.id,phone:user.phone,role:user.role,firstName,lastName,employeeCode,activatedAt};
 }
}
