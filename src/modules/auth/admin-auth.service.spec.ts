import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { PrismaService } from '../../database/prisma.service';
import { AdminAuthService } from './admin-auth.service';
import { adminPasswordScope,adminRecoveryScope,adminScope } from './admin-auth.policy';
import { digest } from './auth.crypto';
import { encryptTotp,newTotpSecret,totpAt } from './admin-totp';
import type { AuthService } from './auth.service';
import type { EmailSender } from './email.service';
import type { AuthRateLimit } from './rate-limit.service';
import type { AuthConfig } from './auth.config';

const pepper='p'.repeat(32),email='admin@example.com',userId='admin-1',password='long-password-123',ticket='t'.repeat(43);
const cfg={pepper,jwtSecret:'j'.repeat(32),sms:'disabled'} as AuthConfig;

describe('AdminAuthService MFA recovery',()=>{
 async function passwordHash(){return argon2.hash(digest(pepper,adminPasswordScope(userId),password),{type:argon2.argon2id});}
 function challenge(purpose:'ACTIVATION'|'MFA_RESET',setupEncrypted:string){
  return {otpHash:null,expiresAt:new Date(Date.now()-1000),attempts:0,lockedUntil:null,ticketHash:digest(pepper,adminScope(userId,purpose,'ticket'),ticket),ticketExpiresAt:new Date(Date.now()+300000),setupEncrypted};
 }
 function fixture(account:object,row:object|null){
  const tx={
   $queryRaw:jest.fn().mockResolvedValue([]),
   adminIdentity:{findUnique:jest.fn().mockResolvedValue(account),update:jest.fn()},
   adminChallenge:{findUnique:jest.fn().mockResolvedValue(row),update:jest.fn(),deleteMany:jest.fn(),create:jest.fn()},
   adminRecoveryCode:{findMany:jest.fn().mockResolvedValue([]),update:jest.fn(),deleteMany:jest.fn(),createMany:jest.fn()},
   user:{update:jest.fn()},session:{updateMany:jest.fn()},accessAudit:{create:jest.fn()},
  };
  const db={$transaction:jest.fn(async(fn:(value:typeof tx)=>Promise<unknown>)=>fn(tx)),adminIdentity:{findUnique:jest.fn().mockResolvedValue(account)},adminChallenge:{findUnique:jest.fn().mockResolvedValue(row)}};
  const service=new AdminAuthService(db as unknown as PrismaService,{} as AuthService,cfg,{enabled:()=>true,sendCode:jest.fn()} as unknown as EmailSender,{check:jest.fn().mockResolvedValue(undefined)} as unknown as AuthRateLimit);
  return {service,tx,db};
 }

 it('returns one-time recovery codes when activation completes',async()=>{
  const secret=newTotpSecret(),setupEncrypted=encryptTotp(secret,pepper,userId);
  const account={userId,email,activatedAt:null,totpEncrypted:null,user:{id:userId,role:'ADMIN',active:true,passwordHash:null}};
  const {service,tx}=fixture(account,challenge('ACTIVATION',setupEncrypted));
  const step=BigInt(Math.floor(Date.now()/30000));
  const result=await service.activate({email,ticket,password,code:totpAt(secret,step)},'127.0.0.1');
  expect(result.recoveryCodes).toHaveLength(10);
  expect(new Set(result.recoveryCodes).size).toBe(10);
  for(const code of result.recoveryCodes)expect(code).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
  expect(tx.adminRecoveryCode.createMany).toHaveBeenCalledWith({data:expect.arrayContaining([expect.objectContaining({userId,codeHash:expect.stringMatching(/^[0-9a-f]{64}$/)})])});
  expect(tx.adminRecoveryCode.createMany.mock.calls[0][0].data).toHaveLength(10);
  expect(tx.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'ADMIN_ACTIVATED'})}));
  expect(tx.user.update).toHaveBeenCalled();
 });

 it('consumes an unused recovery code, clears TOTP and issues an MFA_RESET ticket',async()=>{
  const hash=await passwordHash();
  const code='A1B2-C3D4',codeHash=digest(pepper,adminRecoveryScope(userId),code);
  const account={userId,email,activatedAt:new Date(),totpEncrypted:'encrypted',user:{id:userId,role:'ADMIN',active:true,passwordHash:hash}};
  const {service,tx}=fixture(account,null);
  tx.adminRecoveryCode.findMany.mockResolvedValue([{id:'code-1',userId,codeHash,usedAt:null}]);
  const result=await service.recoverMfa({email,password,code},'127.0.0.1');
  expect(result).toEqual(expect.objectContaining({expiresIn:300,ticket:expect.any(String)}));
  expect(tx.adminRecoveryCode.update).toHaveBeenCalledWith({where:{id:'code-1'},data:{usedAt:expect.any(Date)}});
  expect(tx.adminIdentity.update).toHaveBeenCalledWith({where:{userId},data:{totpEncrypted:null,lastTotpStep:null}});
  expect(tx.session.updateMany).toHaveBeenCalledWith({where:{userId,revokedAt:null},data:{revokedAt:expect.any(Date)}});
  expect(tx.adminChallenge.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({userId,purpose:'MFA_RESET'})}));
  expect(tx.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'ADMIN_MFA_RECOVERY'})}));
 });

 it('rejects a wrong recovery code without consuming or clearing TOTP',async()=>{
  const hash=await passwordHash();
  const account={userId,email,activatedAt:new Date(),totpEncrypted:'encrypted',user:{id:userId,role:'ADMIN',active:true,passwordHash:hash}};
  const {service,tx}=fixture(account,null);
  tx.adminRecoveryCode.findMany.mockResolvedValue([{id:'code-1',userId,codeHash:digest(pepper,adminRecoveryScope(userId),'A1B2-C3D4'),usedAt:null}]);
  await expect(service.recoverMfa({email,password,code:'FFFF-FFFF'},'127.0.0.1')).rejects.toBeInstanceOf(UnauthorizedException);
  expect(tx.adminRecoveryCode.update).not.toHaveBeenCalled();
  expect(tx.adminIdentity.update).not.toHaveBeenCalled();
  expect(tx.session.updateMany).not.toHaveBeenCalled();
 });

 it('re-enrolls TOTP after recovery without replacing the password and rotates codes',async()=>{
  const hash=await passwordHash();
  const secret=newTotpSecret(),setupEncrypted=encryptTotp(secret,pepper,userId);
  const account={userId,email,activatedAt:new Date(),totpEncrypted:null,user:{id:userId,role:'ADMIN',active:true,passwordHash:hash}};
  const {service,tx}=fixture(account,challenge('MFA_RESET',setupEncrypted));
  const step=BigInt(Math.floor(Date.now()/30000));
  const result=await service.activate({email,ticket,password,code:totpAt(secret,step)},'127.0.0.1');
  expect(result.recoveryCodes).toHaveLength(10);
  expect(tx.user.update).not.toHaveBeenCalled();
  expect(tx.adminIdentity.update).toHaveBeenCalledWith({where:{userId},data:expect.objectContaining({totpEncrypted:setupEncrypted})});
  expect(tx.adminRecoveryCode.deleteMany).toHaveBeenCalledWith({where:{userId,usedAt:null}});
  expect(tx.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'ADMIN_MFA_REENROLLED'})}));
 });
});
