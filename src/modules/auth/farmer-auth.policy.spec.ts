import { farmerAccount,farmerEligible,farmerChallengeOwner,farmerScopes,farmerPasswordScope } from './farmer-auth.policy';
import { digest,equalDigest } from './auth.crypto';
import { recoveryState,recoveryScopes } from './market-auth.policy';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { FarmerEnrollDto,FarmerPasswordDto } from './farmer-auth.dto';
describe('Farmer authentication',()=>{
 const farmer={role:'FARMER',active:true},phone='+243812345678';
 it('only allows active Farmers to recover and unused numbers to enroll',()=>{
  expect(farmerAccount(farmer)).toBe(true);expect(farmerEligible('ENROLL',null)).toBe(true);expect(farmerEligible('ENROLL',farmer)).toBe(false);
  for(const role of ['CUSTOMER','RIDER','ADMIN'])expect(farmerEligible('RECOVERY',{role,active:true})).toBe(false);
  expect(farmerEligible('RECOVERY',{...farmer,active:false})).toBe(false);expect(farmerEligible('RECOVERY',farmer)).toBe(true);
 });
 it('binds recovery to the original account',()=>{
  expect(farmerChallengeOwner('RECOVERY','a','a')).toBe(true);expect(farmerChallengeOwner('RECOVERY','a','b')).toBe(false);
  expect(farmerChallengeOwner('RECOVERY',null,null)).toBe(false);expect(farmerChallengeOwner('ENROLL',null,null)).toBe(true);expect(farmerChallengeOwner('ENROLL',null,'a')).toBe(false);
 });
 it('separates OTP, ticket and password scopes across roles and purposes',()=>{
  const enroll=farmerScopes(phone,'ENROLL'),recover=farmerScopes(phone,'RECOVERY');
  const scopes=[enroll.otp,enroll.ticket,recover.otp,recover.ticket,recoveryScopes(phone).otp,'otp:'+phone,farmerPasswordScope('a'),farmerPasswordScope('b')];
  expect(new Set(scopes).size).toBe(scopes.length);
  expect(equalDigest(digest('key',enroll.otp,'1234'),digest('key',recover.otp,'1234'))).toBe(false);
 });
 it('rejects expired, redeemed and locked challenges',()=>{
  const now=new Date(),future=new Date(now.getTime()+300000),row={expiresAt:future,lockedUntil:null,ticketHash:null,ticketExpiresAt:null};
  expect(recoveryState(row,now,'otp')).toBe('ok');
  expect(recoveryState({...row,expiresAt:now},now,'otp')).toBe('invalid');
  expect(recoveryState({...row,ticketHash:'x',ticketExpiresAt:future},now,'otp')).toBe('invalid');
  expect(recoveryState({...row,lockedUntil:future},now,'ticket')).toBe('locked');
  expect(recoveryState({...row,ticketHash:'x',ticketExpiresAt:future},now,'ticket')).toBe('ok');
 });
 it('validates enrollment, disallows empty names and enforces password minimum',async()=>{
  const data={phone,password:'LongPassword1',ticket:'a'.repeat(43),firstName:' Jean ',lastName:'Kabongo',farmName:'Ferme'};
  const dto=plainToInstance(FarmerEnrollDto,data);expect(dto.firstName).toBe('Jean');expect(await validate(dto)).toHaveLength(0);
  expect((await validate(plainToInstance(FarmerEnrollDto,{...data,farmName:'  '}))).length).toBeGreaterThan(0);
  expect((await validate(plainToInstance(FarmerPasswordDto,{phone,password:'1234'}))).length).toBeGreaterThan(0);
 });
});
