import { Inject, Injectable, UnauthorizedException, ConflictException, HttpException, ServiceUnavailableException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG, type AuthConfig } from './auth.config';
import { digest, equalDigest, newOtp, newSecret } from './auth.crypto';
import { AuthService } from './auth.service';
import { SmsSender } from './sms.service';
import { AuthRateLimit } from './rate-limit.service';
import { sessionContext } from './session.policy';
import { recoveryState } from './market-auth.policy';
import { farmerProfileComplete } from '../partners/farmer-profile.policy';
import { farmerAccount, farmerEligible, farmerChallengeOwner, farmerScopes, farmerPasswordScope, type FarmerPurpose } from './farmer-auth.policy';
import type { FarmerEnrollDto, FarmerTicketDto } from './farmer-auth.dto';
const minutes=(n:number)=>new Date(Date.now()+n*60000);
const invalid=()=>new UnauthorizedException('Identifiants invalides ou expirés');
const locked=()=>new HttpException('Compte temporairement verrouillé',429);
@Injectable()
export class FarmerAuthService {
 constructor(private readonly db:PrismaService,private readonly auth:AuthService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly sms:SmsSender,private readonly limits:AuthRateLimit){}
 private hash(scope:string,value:string){return digest(this.cfg.pepper,scope,value);}
 private async lock(tx:Prisma.TransactionClient,phone:string){await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+phone},0))`;}
 private async limit(scope:string,phone:string,ip:string,max=10){await this.limits.check('farmer:'+scope+':ip',ip,100,300);await this.limits.check('farmer:'+scope+':phone',phone,max,300);}
 private passwordHash(userId:string,password:string){return argon2.hash(this.hash(farmerPasswordScope(userId),password),{type:argon2.argon2id});}
 async request(phone:string,purpose:FarmerPurpose,ip:string){
  await this.limit(purpose+':request',phone,ip,3);
  if(this.cfg.sms==='disabled')throw new ServiceUnavailableException('SMS non configuré');
  const otp=newOtp(),otpHash=this.hash(farmerScopes(phone,purpose).otp,otp),where={phone_purpose:{phone,purpose}};
  const sent=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   const user=await tx.user.findUnique({where:{phone}});
   if(!farmerEligible(purpose,user))return false;
   const prior=await tx.farmerChallenge.findUnique({where});
   if(prior?.lockedUntil&&prior.lockedUntil>new Date())return false;
   const userId=user?.id??null;
   const data={userId,otpHash,expiresAt:minutes(5),attempts:prior&&prior.userId===userId&&!prior.lockedUntil?prior.attempts:0,lockedUntil:null,ticketHash:null,ticketExpiresAt:null};
   await tx.farmerChallenge.upsert({where,create:{phone,purpose,...data},update:data});
   return true;
  });
  if(sent){try{await this.sms.sendOtp(phone,otp);}catch{await this.db.farmerChallenge.updateMany({where:{phone,purpose,otpHash},data:{expiresAt:new Date()}});}}
  return {message:'Si le numéro est éligible, un code sera envoyé'};
 }
 async verify(phone:string,otp:string,purpose:FarmerPurpose,ip:string){
  await this.limit(purpose+':verify',phone,ip);
  const ticket=newSecret(),scope=farmerScopes(phone,purpose),where={phone_purpose:{phone,purpose}};
  const result=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   const user=await tx.user.findUnique({where:{phone}});
   const row=await tx.farmerChallenge.findUnique({where});
   if(!row||!farmerEligible(purpose,user)||!farmerChallengeOwner(purpose,row.userId,user?.id??null))return 'invalid';
   const state=recoveryState(row,new Date(),'otp');
   if(state!=='ok')return state;
   if(!equalDigest(row.otpHash,this.hash(scope.otp,otp))){
    const attempts=row.attempts+1;
    await tx.farmerChallenge.update({where,data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
    return attempts>=5?'locked':'invalid';
   }
   await tx.farmerChallenge.update({where,data:{ticketHash:this.hash(scope.ticket,ticket),ticketExpiresAt:minutes(5),expiresAt:new Date()}});
   return 'ok';
  });
  if(result==='locked')throw locked();
  if(result!=='ok')throw invalid();
  return {ticket,expiresIn:300};
 }
 private async ticket(tx:Prisma.TransactionClient,phone:string,purpose:FarmerPurpose,ticket:string,userId:string|null){
  const row=await tx.farmerChallenge.findUnique({where:{phone_purpose:{phone,purpose}}});
  if(!row||!farmerChallengeOwner(purpose,row.userId,userId)||recoveryState(row,new Date(),'ticket')!=='ok'||!row.ticketHash||!equalDigest(row.ticketHash,this.hash(farmerScopes(phone,purpose).ticket,ticket)))throw invalid();
 }
 async enroll(dto:FarmerEnrollDto,ip:string,agent?:string){
  const {phone,password,ticket,firstName,lastName,farmName}=dto;
  await this.limit('enroll',phone,ip,5);
  await this.ticket(this.db,phone,'ENROLL',ticket,null);
  const id=randomUUID(),passwordHash=await this.passwordHash(id,password);
  // Existing schema requires pinHash. No usable Market PIN is issued to a Farmer.
  const pinHash=await argon2.hash(newSecret(),{type:argon2.argon2id});
  const session=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   await this.ticket(tx,phone,'ENROLL',ticket,null);
   if(await tx.user.findUnique({where:{phone}}))throw new ConflictException('Compte déjà créé');
   await tx.user.create({data:{id,phone,role:'FARMER',passwordHash,pinHash,farmerIdentity:{create:{firstName,lastName,farmName}}}});
   await tx.farmerChallenge.deleteMany({where:{phone}});
   await tx.enrollment.deleteMany({where:{phone}});
   await tx.farmerLoginAttempt.deleteMany({where:{phone}});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'FARMER_ENROLLED',details:{method:'SMS'}}});
   return this.auth.createSession(tx,id,undefined,{role:'FARMER',stage:'ENROLL',identifier:phone,context:sessionContext(ip,agent)});
  });
  return this.auth.tokens(session);
 }
 async login(phone:string,password:string,ip:string,agent?:string){
  await this.limit('login',phone,ip);
  const result=await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   const previous=await tx.farmerLoginAttempt.findUnique({where:{phone}});
   const user=await tx.user.findUnique({where:{phone}});
   const event={role:'FARMER' as const,stage:'PASSWORD' as const,identifier:phone,userId:user?.role==='FARMER'?user.id:null,context:sessionContext(ip,agent)};
   if(previous?.lockedUntil&&previous.lockedUntil>new Date()){await this.auth.recordLogin(tx,{...event,outcome:'LOCKED'});return 'locked' as const;}
   if(!farmerAccount(user)||!user.passwordHash||!await argon2.verify(user.passwordHash,this.hash(farmerPasswordScope(user.id),password))){
    const attempts=(previous?.lockedUntil?0:previous?.attempts??0)+1;
    const data={attempts,lockedUntil:attempts>=5?minutes(15):null};
    await tx.farmerLoginAttempt.upsert({where:{phone},create:{phone,...data},update:data});
    await this.auth.recordLogin(tx,{...event,outcome:attempts>=5?'LOCKED':'FAILED'});
    return attempts>=5?'locked' as const:'invalid' as const;
   }
   await tx.farmerLoginAttempt.deleteMany({where:{phone}});
   return this.auth.createSession(tx,user.id,undefined,{role:'FARMER',stage:'PASSWORD',identifier:phone,context:sessionContext(ip,agent)});
  });
  if(result==='locked')throw locked();
  if(result==='invalid')throw invalid();
  return this.auth.tokens(result);
 }
 async reset(dto:FarmerTicketDto,ip:string){
  const {phone,password,ticket}=dto;
  await this.limit('reset',phone,ip,5);
  const candidate=await this.db.user.findUnique({where:{phone}});
  if(!farmerAccount(candidate))throw invalid();
  await this.ticket(this.db,phone,'RECOVERY',ticket,candidate.id);
  const passwordHash=await this.passwordHash(candidate.id,password);
  await this.db.$transaction(async tx=>{
   await this.lock(tx,phone);
   const user=await tx.user.findUnique({where:{phone}});
   if(!farmerAccount(user)||user.id!==candidate.id)throw invalid();
   await this.ticket(tx,phone,'RECOVERY',ticket,user.id);
   await tx.user.update({where:{id:user.id},data:{passwordHash}});
   await tx.farmerChallenge.deleteMany({where:{phone,purpose:'RECOVERY'}});
   await tx.phoneChange.deleteMany({where:{userId:user.id}});
   await tx.payoutChallenge.deleteMany({where:{userId:user.id}});
  await tx.financialPinChallenge.deleteMany({where:{userId:user.id}});
  await tx.financialAuthorization.deleteMany({where:{userId:user.id,consumedAt:null}});
  await tx.financialPin.updateMany({where:{userId:user.id},data:{protectedUntil:new Date(Date.now()+86400000)}});
   await tx.farmerLoginAttempt.deleteMany({where:{phone}});
   await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
   await tx.accessAudit.create({data:{actorId:user.id,targetId:user.id,action:'FARMER_PASSWORD_RESET',details:{method:'SMS'}}});
  });
 }
 async me(userId:string){
  const user=await this.db.user.findUnique({where:{id:userId},select:{id:true,role:true,active:true,phone:true,farmerIdentity:{select:{firstName:true,lastName:true,farmName:true}},partnerProfiles:{where:{role:'FARMER'},select:{userId:true,role:true,revision:true,firstName:true,lastName:true,farmName:true,pickupCity:true,commune:true,address:true,pickupLandmark:true,pickupInstructions:true,latitude:true,longitude:true},take:1}}});
  if(!farmerAccount(user))throw new ForbiddenException();
  const p=user.partnerProfiles[0];return {id:user.id,role:user.role,phone:user.phone,profile:p?{firstName:p.firstName,lastName:p.lastName,farmName:p.farmName}:user.farmerIdentity,professionalProfileCompleted:farmerProfileComplete(p)};
 }
}
