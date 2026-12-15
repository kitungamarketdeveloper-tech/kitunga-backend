import { adminEligible,adminScope,adminPasswordScope,normalizeEmail } from './admin-auth.policy';
import { acceptedTotpStep,totpAt,base32,encryptTotp,decryptTotp } from './admin-totp';
import { emailConfig } from './email.service';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdminPasswordDto,AdminMfaDto } from './admin-auth.dto';
describe('Admin authentication',()=>{
 const pending={activatedAt:null,totpEncrypted:null,user:{role:'ADMIN',active:true,passwordHash:null}};
 const active={...pending,activatedAt:new Date(),totpEncrypted:'encrypted',user:{...pending.user,passwordHash:'hash'}};
 it('requires activation and MFA enrollment before login',()=>{
  expect(adminEligible(pending,'ACTIVATION')).toBe(true);expect(adminEligible(pending,'LOGIN')).toBe(false);
  expect(adminEligible(active,'LOGIN')).toBe(true);expect(adminEligible(active,'RECOVERY')).toBe(true);expect(adminEligible(active,'ACTIVATION')).toBe(false);
  expect(adminEligible({...active,user:{...active.user,active:false}},'LOGIN')).toBe(false);expect(adminEligible({...active,user:{...active.user,role:'CUSTOMER'}},'LOGIN')).toBe(false);
 });
 it('matches RFC 6238 SHA1 test vector and rejects replay',()=>{
  const key=Buffer.from('12345678901234567890'),now=new Date(59000);
  expect(totpAt(key,1n,8)).toBe('94287082');expect(totpAt(key,1n)).toBe('287082');
  expect(acceptedTotpStep(key,'287082',now,null)).toBe(1n);expect(acceptedTotpStep(key,'287082',now,1n)).toBeNull();
  expect(acceptedTotpStep(key,'00000',now,null)).toBeNull();expect(base32(Buffer.from('foo'))).toBe('MZXW6');
 });
 it('encrypts TOTP secrets and binds them to account and pepper',()=>{
  const key=Buffer.from('12345678901234567890'),encrypted=encryptTotp(key,'pepper','id');
  expect(decryptTotp(encrypted,'pepper','id')).toEqual(key);expect(()=>decryptTotp(encrypted,'pepper','other')).toThrow();expect(()=>decryptTotp(encrypted,'wrong','id')).toThrow();
 });
 it('isolates challenges and passwords',()=>{
  expect(new Set([adminScope('a','ACTIVATION','otp'),adminScope('a','RECOVERY','otp'),adminScope('a','LOGIN','ticket'),adminScope('b','LOGIN','ticket'),adminPasswordScope('a')]).size).toBe(5);
  expect(normalizeEmail(' ADMIN@EXAMPLE.COM ')).toBe('admin@example.com');
 });
 it('requires actual provider configuration and disables mock in production',()=>{
  expect(emailConfig({}).provider).toBe('disabled');expect(()=>emailConfig({NODE_ENV:'production',EMAIL_PROVIDER:'mock'})).toThrow();expect(()=>emailConfig({EMAIL_PROVIDER:'resend'})).toThrow();
 });
 it('validates email, password and MFA code',async()=>{
  expect(await validate(plainToInstance(AdminPasswordDto,{email:'ADMIN@EXAMPLE.COM',password:'long-password-123'}))).toHaveLength(0);
  expect((await validate(plainToInstance(AdminPasswordDto,{email:'bad',password:'1234'}))).length).toBeGreaterThan(0);
  expect((await validate(plainToInstance(AdminMfaDto,{email:'a@example.com',ticket:'a'.repeat(43),code:'1234'}))).length).toBeGreaterThan(0);
 });
});
