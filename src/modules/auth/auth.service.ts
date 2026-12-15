import { Inject, Injectable, UnauthorizedException, ConflictException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service';
import { AUTH_CONFIG, type AuthConfig } from './auth.config';
import { digest, equalDigest, newOtp, newSecret } from './auth.crypto';
import { SmsSender } from './sms.service';
import { recoveryState, recoveryScopes, marketAccount } from './market-auth.policy';
import { AuthRateLimit } from './rate-limit.service';
import { sessionContext,type SessionContext,type LoginRole,type LoginOutcome,type LoginStage } from './session.policy';
const minutes = (n:number) => new Date(Date.now()+n*60000);
const invalid = () => new UnauthorizedException('Identifiants invalides ou expirés');
const locked = () => new HttpException('Compte temporairement verrouillé',429);
@Injectable()
export class AuthService {
  constructor(private readonly db: PrismaService, private readonly jwt: JwtService, @Inject(AUTH_CONFIG) private readonly cfg: AuthConfig, private readonly sms: SmsSender, private readonly limits: AuthRateLimit) {}
  private hash(scope:string,value:string) { return digest(this.cfg.pepper,scope,value); }
  private async lock(tx: Prisma.TransactionClient, key:string) { await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key},0))`; }
  private async limit(scope:string,phone:string,ip:string,max=10) {
    await this.limits.check(scope+':ip',ip,100,300);
    await this.limits.check(scope+':phone',phone,max,300);
  }
  async requestOtp(phone:string,ip:string) {
    await this.limit('request',phone,ip,3);
    const otp = newOtp();
    const otpHash = this.hash('otp:'+phone,otp);
    const sent = await this.db.$transaction(async tx => {
      await this.lock(tx,'phone:'+phone);
      if (await tx.user.findUnique({where:{phone}})) return false;
      const old = await tx.enrollment.findUnique({where:{phone}});
      if (old?.lockedUntil && old.lockedUntil > new Date()) return false;
      await tx.enrollment.upsert({where:{phone},create:{phone,otpHash,expiresAt:minutes(5)},update:{otpHash,expiresAt:minutes(5),ticketHash:null,ticketExpiresAt:null,attempts:old?.lockedUntil ? 0 : old?.attempts ?? 0,lockedUntil:null}});
      return true;
    });
    if (sent) {
      try { await this.sms.sendOtp(phone,otp); }
      catch (error) { await this.db.enrollment.updateMany({where:{phone,otpHash},data:{expiresAt:new Date()}}); throw error; }
    }
    return {message:'Si le numéro est éligible, un code sera envoyé'};
  }
  async verifyOtp(phone:string,otp:string,ip:string) {
    await this.limit('verify',phone,ip);
    const ticket = newSecret();
    const result = await this.db.$transaction(async tx => {
      await this.lock(tx,'phone:'+phone);
      const row = await tx.enrollment.findUnique({where:{phone}});
      if (!row) return 'invalid';
      if (row.lockedUntil && row.lockedUntil > new Date()) return 'locked';
      if (row.expiresAt <= new Date() || row.ticketHash) return 'invalid';
      if (!equalDigest(row.otpHash,this.hash('otp:'+phone,otp))) {
        const attempts = row.attempts+1;
        await tx.enrollment.update({where:{phone},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
        return attempts>=5?'locked':'invalid';
      }
      await tx.enrollment.update({where:{phone},data:{ticketHash:this.hash('ticket:'+phone,ticket),ticketExpiresAt:minutes(5),expiresAt:new Date()}});
      return 'ok';
    });
    if(result==='locked') throw locked();
    if(result!=='ok') throw invalid();
    return {ticket,expiresIn:300};
  }
  async enroll(phone:string,pin:string,ticket:string,ip:string,displayName:string,agent?:string) {
    await this.limit('enroll',phone,ip,5);
    const pinHash = await argon2.hash(this.hash('pin:'+phone,pin),{type:argon2.argon2id});
    const result = await this.db.$transaction(async tx => {
      await this.lock(tx,'phone:'+phone);
      const row = await tx.enrollment.findUnique({where:{phone}});
      if (!row?.ticketHash || !row.ticketExpiresAt || row.ticketExpiresAt <= new Date() || !equalDigest(row.ticketHash,this.hash('ticket:'+phone,ticket))) return null;
      if(await tx.user.findUnique({where:{phone}})) throw new ConflictException('Compte déjà créé');
      const user=await tx.user.create({data:{phone,pinHash,customerProfile:{create:{displayName}}}});
      await tx.enrollment.delete({where:{phone}});
      return this.createSession(tx,user.id,undefined,{role:'CUSTOMER',stage:'ENROLL',identifier:phone,context:sessionContext(ip,agent)});
    });
    if(!result) throw invalid();
    return this.tokens(result);
  }
  async login(phone:string,pin:string,ip:string,agent?:string) {
    await this.limit('login',phone,ip);
    const result=await this.db.$transaction(async tx=>{
      await this.lock(tx,'phone:'+phone);
      const previous=await tx.pinAttempt.findUnique({where:{phone}});
      const user=await tx.user.findUnique({where:{phone}});
      const event={role:'CUSTOMER' as const,stage:'PIN' as const,identifier:phone,userId:user?.role==='CUSTOMER'?user.id:null,context:sessionContext(ip,agent)};
      if(previous?.lockedUntil && previous.lockedUntil>new Date()){await this.recordLogin(tx,{...event,outcome:'LOCKED'});return 'locked' as const;}
      if(!marketAccount(user) || !await argon2.verify(user.pinHash,this.hash('pin:'+phone,pin))) {
        const attempts=(previous?.lockedUntil?0:previous?.attempts??0)+1;
        const data={attempts,lockedUntil:attempts>=5?minutes(15):null};
        await tx.pinAttempt.upsert({where:{phone},create:{phone,...data},update:data});
        await this.recordLogin(tx,{...event,outcome:attempts>=5?'LOCKED':'FAILED'});
        return attempts>=5?'locked' as const:'invalid' as const;
      }
      await tx.pinAttempt.deleteMany({where:{phone}});
      return this.createSession(tx,user.id,undefined,{role:'CUSTOMER',stage:'PIN',identifier:phone,context:sessionContext(ip,agent)});
    });
    if(result==='locked') throw locked();
    if(result==='invalid') throw invalid();
    return this.tokens(result);
  }
  async requestPinRecovery(phone:string,ip:string) {
    await this.limit('pin-recovery-request',phone,ip,3);
    if(this.cfg.sms==='disabled') throw new ServiceUnavailableException('SMS non configuré');
    const otp=newOtp(), otpHash=this.hash(recoveryScopes(phone).otp,otp);
    const sent=await this.db.$transaction(async tx=>{
      await this.lock(tx,'phone:'+phone);
      const user=await tx.user.findUnique({where:{phone}});
      if(!marketAccount(user)) return false;
      const old=await tx.pinRecovery.findUnique({where:{phone}});
      if(old?.lockedUntil && old.lockedUntil>new Date()) return false;
      const data={userId:user.id,otpHash,expiresAt:minutes(5),ticketHash:null,ticketExpiresAt:null,attempts:old?.userId===user.id&&!old.lockedUntil?old.attempts:0,lockedUntil:null};
      await tx.pinRecovery.upsert({where:{phone},create:{phone,...data},update:data});
      return true;
    });
    if(sent){
      try{await this.sms.sendOtp(phone,otp);}
      catch{await this.db.pinRecovery.updateMany({where:{phone,otpHash},data:{expiresAt:new Date()}});}
    }
    return {message:'Si le compte est éligible, un code sera envoyé'};
  }
  async verifyPinRecovery(phone:string,otp:string,ip:string){
    await this.limit('pin-recovery-verify',phone,ip);
    const ticket=newSecret();
    const result=await this.db.$transaction(async tx=>{
      await this.lock(tx,'phone:'+phone);
      const user=await tx.user.findUnique({where:{phone}});
      const row=await tx.pinRecovery.findUnique({where:{phone}});
      if(!marketAccount(user)||!row||row.userId!==user.id) return 'invalid';
      const state=recoveryState(row,new Date(),'otp');
      if(state!=='ok') return state;
      if(!equalDigest(row.otpHash,this.hash(recoveryScopes(phone).otp,otp))){
        const attempts=row.attempts+1;
        await tx.pinRecovery.update({where:{phone},data:{attempts,lockedUntil:attempts>=5?minutes(15):null}});
        return attempts>=5?'locked':'invalid';
      }
      await tx.pinRecovery.update({where:{phone},data:{ticketHash:this.hash(recoveryScopes(phone).ticket,ticket),ticketExpiresAt:minutes(5),expiresAt:new Date()}});
      return 'ok';
    });
    if(result==='locked') throw locked();
    if(result!=='ok') throw invalid();
    return {ticket,expiresIn:300};
  }
  async resetPin(phone:string,pin:string,ticket:string,ip:string){
    await this.limit('pin-recovery-reset',phone,ip,5);
    const ticketHash=this.hash(recoveryScopes(phone).ticket,ticket);
    // Avoid expensive hashing for obviously invalid tickets; repeat checks under lock.
    const candidate=await this.db.pinRecovery.findUnique({where:{phone}});
    if(!candidate?.ticketHash||!equalDigest(candidate.ticketHash,ticketHash)||recoveryState(candidate,new Date(),'ticket')!=='ok')throw invalid();
    const pinHash=await argon2.hash(this.hash('pin:'+phone,pin),{type:argon2.argon2id});
    const result=await this.db.$transaction(async tx=>{
      await this.lock(tx,'phone:'+phone);
      const user=await tx.user.findUnique({where:{phone}});
      const row=await tx.pinRecovery.findUnique({where:{phone}});
      if(!marketAccount(user)||!row||row.userId!==user.id||recoveryState(row,new Date(),'ticket')!=='ok'||!row.ticketHash||!equalDigest(row.ticketHash,ticketHash))return false;
      await tx.user.update({where:{id:user.id},data:{pinHash}});
      await tx.pinRecovery.delete({where:{phone}});
      await tx.phoneChange.deleteMany({where:{userId:user.id}});
      await tx.pinAttempt.deleteMany({where:{phone}});
      await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
      await tx.accessAudit.create({data:{actorId:user.id,targetId:user.id,action:'MARKET_PIN_RESET',details:{method:'SMS'}}});
      return true;
    });
    if(!result)throw invalid();
  }
  async recordLogin(tx:Prisma.TransactionClient,event:{role:LoginRole;stage:LoginStage;outcome:LoginOutcome;identifier?:string;userId?:string|null;sessionId?:string;context:SessionContext}){
    const {identifier,context,...data}=event;
    await tx.loginEvent.create({data:{...data,...context,identifierHash:identifier?this.hash('login-event:'+event.role,identifier):null}});
  }
  async createSession(tx:Prisma.TransactionClient,userId:string,mfaVerifiedAt?:Date,login?:{role:LoginRole;stage:LoginStage;identifier:string;context:SessionContext}) {
    const refreshToken=newSecret();
    const session=await tx.session.create({data:{userId,expiresAt:minutes(mfaVerifiedAt?8*60:30*24*60),mfaVerifiedAt,createdAt:new Date(),lastSeenAt:new Date(),...login?.context,tokens:{create:{hash:this.hash('refresh',refreshToken)}}}});
    if(login)await this.recordLogin(tx,{...login,outcome:'SUCCESS',userId,sessionId:session.id});
    return {sessionId:session.id,userId,refreshToken};
  }
  async tokens(data:{sessionId:string,userId:string,refreshToken:string}) {
    const accessToken=await this.jwt.signAsync({sub:data.userId,sid:data.sessionId});
    return {accessToken,refreshToken:data.refreshToken,tokenType:'Bearer',expiresIn:900};
  }
  async refresh(token:string,ip:string,role:'CUSTOMER'|'FARMER'|'RIDER'|'ADMIN'='CUSTOMER') {
    await this.limits.check('refresh:ip',ip,100,300);
    const hash=this.hash('refresh',token);
    const result=await this.db.$transaction(async tx=>{
      const initial=await tx.refreshToken.findUnique({where:{hash}});
      if(!initial) return null;
      await this.lock(tx,'session:'+initial.sessionId);
      const row=await tx.refreshToken.findUnique({where:{hash},include:{session:{include:{user:{include:{riderIdentity:true,adminIdentity:true}}}}}});
      if(!row || row.session.revokedAt || row.session.expiresAt<=new Date() || !row.session.user.active || row.session.user.role!==role || (role!=='CUSTOMER'&&!row.session.user.passwordHash) || (role==='RIDER'&&!row.session.user.riderIdentity?.activatedAt) || (role==='ADMIN'&&(!row.session.mfaVerifiedAt||!row.session.user.adminIdentity?.activatedAt||!row.session.user.adminIdentity?.totpEncrypted))) return null;
      if(row.usedAt){ await tx.session.update({where:{id:row.sessionId},data:{revokedAt:new Date()}}); await this.recordLogin(tx,{role,stage:'REFRESH',outcome:'REPLAY',userId:row.session.userId,sessionId:row.sessionId,context:sessionContext(ip,undefined)}); return null; }
      const refreshToken=newSecret();
      await tx.refreshToken.update({where:{hash},data:{usedAt:new Date()}});
      await tx.refreshToken.create({data:{hash:this.hash('refresh',refreshToken),sessionId:row.sessionId}});
      await tx.session.update({where:{id:row.sessionId},data:{lastSeenAt:new Date()}});
      return {sessionId:row.sessionId,userId:row.session.userId,refreshToken};
    });
    if(!result) throw invalid();
    return this.tokens(result);
  }
  async logout(sessionId:string,userId:string) {
    await this.db.$transaction(async tx=>{await this.lock(tx,'session:'+sessionId); await tx.session.updateMany({where:{id:sessionId,userId,revokedAt:null},data:{revokedAt:new Date()}});});
  }
}
