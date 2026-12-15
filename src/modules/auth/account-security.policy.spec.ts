import { phoneChangeAllowed,validCredential,phoneChangeScope,phoneChangeState } from './account-security.policy';
import { digest,equalDigest } from './auth.crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ConfirmPhoneChangeDto,ChangeCredentialDto } from './account-security.dto';
describe('Account security policy',()=>{
 const now=new Date(),expected={id:'change',sessionId:'session',oldPhone:'+243812345678',newPhone:'+243812345679'},row={...expected,expiresAt:new Date(now.getTime()+300000),lockedUntil:null};
 it('allows self-service number changes only for Market and Farmer',()=>{
  expect(phoneChangeAllowed('CUSTOMER')).toBe(true);expect(phoneChangeAllowed('FARMER')).toBe(true);
  expect(phoneChangeAllowed('RIDER')).toBe(false);expect(phoneChangeAllowed('ADMIN')).toBe(false);
 });
 it('enforces distinct credential formats by role',()=>{
  expect(validCredential('CUSTOMER','0123')).toBe(true);expect(validCredential('CUSTOMER','12345')).toBe(false);
  expect(validCredential('FARMER','12345678')).toBe(true);expect(validCredential('RIDER','1234567')).toBe(false);
  expect(validCredential('ADMIN','12345678901')).toBe(false);expect(validCredential('ADMIN','123456789012')).toBe(true);expect(validCredential('OTHER','longpassword')).toBe(false);
 });
 it('binds a challenge to session, request and both numbers',()=>{
  expect(phoneChangeState(row,expected,now)).toBe('ok');
  for(const variant of [{id:'other'},{sessionId:'other'},{oldPhone:'other'},{newPhone:'other'}])expect(phoneChangeState(row,{...expected,...variant},now)).toBe('invalid');
 });
 it('rejects expired and locked requests',()=>{
  expect(phoneChangeState({...row,expiresAt:now},expected,now)).toBe('invalid');
  expect(phoneChangeState({...row,lockedUntil:row.expiresAt},expected,now)).toBe('locked');
 });
 it('isolates the two codes and successive requests cryptographically',()=>{
  const a=phoneChangeScope('id','old',expected.oldPhone),b=phoneChangeScope('id','new',expected.newPhone);
  expect(equalDigest(digest('key',a,'1234'),digest('key',b,'1234'))).toBe(false);
  expect(phoneChangeScope('another','old',expected.oldPhone)).not.toBe(a);
 });
 it('validates both codes, request UUID and optional MFA format',async()=>{
  const data={changeId:'8a5df47b-632b-4af1-9157-a6c717a0912d',newPhone:expected.newPhone,currentSecret:'0123',oldCode:'1234',newCode:'4567'};
  expect(await validate(plainToInstance(ConfirmPhoneChangeDto,data))).toHaveLength(0);
  expect((await validate(plainToInstance(ConfirmPhoneChangeDto,{...data,oldCode:'123'}))).length).toBeGreaterThan(0);
  expect((await validate(plainToInstance(ChangeCredentialDto,{currentSecret:'1234',newSecret:'5678',mfaCode:'1234'}))).length).toBeGreaterThan(0);
 });
});
