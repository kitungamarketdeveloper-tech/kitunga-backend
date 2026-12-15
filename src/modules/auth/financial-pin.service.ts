import { Inject,Injectable,UnauthorizedException,ForbiddenException,ConflictException,BadRequestException,HttpException,ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG,type AuthConfig } from './auth.config';
import { digest,equalDigest,newOtp,newSecret } from './auth.crypto';
import { AuthRateLimit } from './rate-limit.service';
import { SmsSender } from './sms.service';
import { destinationEligible } from '../payouts/payout.policy';
import { farmerPasswordScope } from './farmer-auth.policy';
import { financialPinScope,financialOtpScope,financialAmount,financialState,grantMatches } from './financial-pin.policy';
import type { AuthRequest } from './auth.guard';
import type { FinancialRequestDto,FinancialConfirmDto,FinancialChangeDto,FinancialAuthorizeDto } from './financial-pin.dto';
type Identity=AuthRequest['identity'];
type Intent={intentId:string;destinationId:string;amountMinor:bigint;currency:string};
const minutes=(n:number)=>new Date(Date.now()+n*60000);
const invalid=()=>new UnauthorizedException('Vérification invalide ou expirée');
const locked=()=>new HttpException('PIN financier temporairement verrouillé',429);
@Injectable()
export class FinancialPinService {
 constructor(private readonly db:PrismaService,@Inject(AUTH_CONFIG) private readonly cfg:AuthConfig,private readonly sms:SmsSender,private readonly limits:AuthRateLimit){}
 private hash(scope:string,value:string){return digest(this.cfg.pepper,scope,value);}
 private async limit(action:string,i:Identity,ip:string,max=5){
  if(i.role!=='FARMER')throw new ForbiddenException();
  await this.limits.check('financial:'+action+':ip',ip,60,300);await this.limits.check('financial:'+action+':user',i.userId,max,300);
 }
 // Call this first in a future payout transaction, before wallet/ledger row locks.
 private async lock(tx:Prisma.TransactionClient,i:Identity){
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+i.phone},0))`;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
 }
 private async transaction<T>(i:Identity,fn:(tx:Prisma.TransactionClient)=>Promise<T>){if(i.role!=='FARMER')throw new ForbiddenException();return this.db.$transaction(async tx=>{await this.lock(tx,i);return fn(tx);});}
 private async account(tx:Prisma.TransactionClient,i:Identity){
  const user=await tx.user.findUnique({where:{id:i.userId}}),session=await tx.session.findUnique({where:{id:i.sessionId}});
  if(!user?.active||user.role!=='FARMER'||user.phone!==i.phone||!user.passwordHash||!session||session.userId!==user.id||session.revokedAt||session.expiresAt<=new Date())throw invalid();return user;
 }
 private async password(tx:Prisma.TransactionClient,i:Identity,password:string){
  const user=await this.account(tx,i);
  if(!user.passwordHash||!await argon2.verify(user.passwordHash,this.hash(farmerPasswordScope(user.id),password)))throw invalid();
 }
 private async pinHash(id:string,pin:string){return argon2.hash(this.hash(financialPinScope(id),pin),{type:argon2.argon2id});}
 private async invalidate(tx:Prisma.TransactionClient,id:string){await tx.financialAuthorization.deleteMany({where:{userId:id,consumedAt:null}});}
 private async audit(tx:Prisma.TransactionClient,id:string,action:string){await tx.accessAudit.create({data:{actorId:id,targetId:id,action,details:{}}});}
 async status(i:Identity){
  return this.transaction(i,async tx=>{await this.account(tx,i);const p=await tx.financialPin.findUnique({where:{userId:i.userId}});return {configured:!!p,lockedUntil:p?.lockedUntil??null,protectedUntil:p?.protectedUntil??null};});
 }
 async request(i:Identity,dto:FinancialRequestDto,ip:string){
  await this.limit('request',i,ip,3);if(this.cfg.sms==='disabled')throw new ServiceUnavailableException('SMS non configuré');
  const otp=newOtp(),otpHash=this.hash(financialOtpScope(i.userId,i.sessionId,i.phone,dto.purpose),otp);
  await this.transaction(i,async tx=>{
   await this.password(tx,i,dto.password);
   const p=await tx.financialPin.findUnique({where:{userId:i.userId}});
   if((dto.purpose==='SETUP')===!!p)throw new ConflictException('Opération non applicable');
   const old=await tx.financialPinChallenge.findUnique({where:{userId:i.userId}});
   if(old?.lockedUntil&&old.lockedUntil>new Date())throw locked();
   const data={sessionId:i.sessionId,phone:i.phone,purpose:dto.purpose,otpHash,expiresAt:minutes(5),attempts:old&&!old.lockedUntil?old.attempts:0,lockedUntil:null};
   await tx.financialPinChallenge.upsert({where:{userId:i.userId},create:{userId:i.userId,...data},update:data});
  });
  try{await this.sms.sendOtp(i.phone,otp);}catch{await this.db.financialPinChallenge.updateMany({where:{userId:i.userId,otpHash},data:{expiresAt:new Date()}});throw new ServiceUnavailableException('Envoi SMS indisponible');}
  return {expiresIn:300};
 }
 async confirm(i:Identity,dto:FinancialConfirmDto,ip:string){
  await this.limit('confirm',i,ip,10);
  const result=await this.transaction(i,async tx=>{
   await this.password(tx,i,dto.password);
   const p=await tx.financialPin.findUnique({where:{userId:i.userId}});
   if((dto.purpose==='SETUP')===!!p)throw new ConflictException('Opération non applicable');
   const row=await tx.financialPinChallenge.findUnique({where:{userId:i.userId}});
   if(!row||row.sessionId!==i.sessionId||row.phone!==i.phone||row.purpose!==dto.purpose)return 'invalid';
   const state=financialState(row,new Date());if(state!=='ok')return state;
   if(!equalDigest(row.otpHash,this.hash(financialOtpScope(i.userId,i.sessionId,i.phone,dto.purpose),dto.otp))){
    const attempts=row.attempts+1;await tx.financialPinChallenge.update({where:{userId:i.userId},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});return attempts>=5?'locked':'invalid';
   }
   const data={hash:await this.pinHash(i.userId,dto.newPin),attempts:0,lockedUntil:null,protectedUntil:dto.purpose==='RECOVERY'?minutes(24*60):null};
   await tx.financialPin.upsert({where:{userId:i.userId},create:{userId:i.userId,...data},update:data});
   await tx.financialPinChallenge.delete({where:{userId:i.userId}});await this.invalidate(tx,i.userId);
   await this.audit(tx,i.userId,dto.purpose==='SETUP'?'FINANCIAL_PIN_CREATED':'FINANCIAL_PIN_RESET');return 'ok';
  });
  if(result==='locked')throw locked();if(result!=='ok')throw invalid();
 }
 private async verifyPin(tx:Prisma.TransactionClient,id:string,pin:string){
  const p=await tx.financialPin.findUnique({where:{userId:id}});
  if(!p)return 'invalid';
  if(p.lockedUntil&&p.lockedUntil>new Date())return 'locked';
  if(!await argon2.verify(p.hash,this.hash(financialPinScope(id),pin))){
   const attempts=(p.lockedUntil?0:p.attempts)+1;await tx.financialPin.update({where:{userId:id},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
   if(attempts>=5){await this.invalidate(tx,id);await this.audit(tx,id,'FINANCIAL_PIN_LOCKED');}return attempts>=5?'locked':'invalid';
  }
  await tx.financialPin.update({where:{userId:id},data:{attempts:0,lockedUntil:null}});return 'ok';
 }
 async change(i:Identity,dto:FinancialChangeDto,ip:string){
  await this.limit('change',i,ip);if(dto.currentPin===dto.newPin)throw new BadRequestException('PIN inchangé');
  const result=await this.transaction(i,async tx=>{
   await this.password(tx,i,dto.password);const state=await this.verifyPin(tx,i.userId,dto.currentPin);if(state!=='ok')return state;
   await tx.financialPin.update({where:{userId:i.userId},data:{hash:await this.pinHash(i.userId,dto.newPin)}});
   await tx.financialPinChallenge.deleteMany({where:{userId:i.userId}});await this.invalidate(tx,i.userId);await this.audit(tx,i.userId,'FINANCIAL_PIN_CHANGED');return 'ok';
  });if(result==='locked')throw locked();if(result!=='ok')throw invalid();
 }
 private async assertDestination(tx:Prisma.TransactionClient,id:string,destinationId:string){
  const p=await tx.partnerProfile.findUnique({where:{userId_role:{userId:id,role:'FARMER'}}});
  const d=await tx.payoutDestination.findUnique({where:{id:destinationId},include:{operator:true}});
  if(!p||!destinationEligible(d,id,p.revision,new Date())||!await tx.kycRequest.findFirst({where:{userId:id,role:'FARMER',revision:p.revision,status:'APPROVED',policyVersion:2}}))throw new ForbiddenException('Destination de retrait non éligible');
 }
 async authorize(i:Identity,dto:FinancialAuthorizeDto,ip:string){
  await this.limit('authorize',i,ip,10);
  let amountMinor:bigint;try{amountMinor=financialAmount(dto.amountMinor);}catch{throw new BadRequestException('Montant invalide');}
  const token=newSecret();
  const result=await this.transaction(i,async tx=>{
   await this.account(tx,i);await this.assertDestination(tx,i.userId,dto.destinationId);const p=await tx.financialPin.findUnique({where:{userId:i.userId}});
   if(p?.protectedUntil&&p.protectedUntil>new Date())throw new ForbiddenException('Opérations financières temporairement suspendues');
   const state=await this.verifyPin(tx,i.userId,dto.pin);if(state!=='ok')return state;
   await this.invalidate(tx,i.userId);
   await tx.financialAuthorization.create({data:{userId:i.userId,sessionId:i.sessionId,tokenHash:this.hash('financial:withdrawal:authorization',token),intentId:dto.intentId,destinationId:dto.destinationId,amountMinor,currency:dto.currency,expiresAt:minutes(2)}});
   await this.audit(tx,i.userId,'FINANCIAL_AUTHORIZATION_ISSUED');return 'ok';
  });if(result==='locked')throw locked();if(result!=='ok')throw invalid();return {authorization:token,expiresIn:120};
 }
 // Internal only. Future payout service must validate KYC, destination, fees, balance and idempotency,
 // then consume within the SAME transaction as reservation of funds, before wallet locks.
 async consumeInTransaction(tx:Prisma.TransactionClient,i:Identity,token:string,intent:Intent){
  if(i.role!=='FARMER')throw new ForbiddenException();
  await this.lock(tx,i);await this.account(tx,i);await this.assertDestination(tx,i.userId,intent.destinationId);
  const p=await tx.financialPin.findUnique({where:{userId:i.userId}}),now=new Date();
  if(!p||(p.lockedUntil&&p.lockedUntil>now)||(p.protectedUntil&&p.protectedUntil>now))throw invalid();
  const row=await tx.financialAuthorization.findUnique({where:{tokenHash:this.hash('financial:withdrawal:authorization',token)}});
  if(!row||!grantMatches(row,i.userId,i.sessionId,intent,now))throw invalid();
  const changed=await tx.financialAuthorization.updateMany({where:{id:row.id,consumedAt:null,expiresAt:{gt:now}},data:{consumedAt:now}});
  if(changed.count!==1)throw invalid();
 }
}
