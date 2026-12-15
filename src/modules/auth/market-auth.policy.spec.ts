import { marketAccount, recoveryScopes, recoveryState } from './market-auth.policy';
import { digest, equalDigest } from './auth.crypto';
const now=new Date('2026-12-15T12:00:00Z');
const valid={expiresAt:new Date(now.getTime()+300000),lockedUntil:null,ticketHash:null,ticketExpiresAt:null};
describe('Market authentication policy',()=>{
 it('allows only active customers',()=>{expect(marketAccount({role:'CUSTOMER',active:true})).toBe(true);for(const role of ['ADMIN','FARMER','RIDER'])expect(marketAccount({role,active:true})).toBe(false);expect(marketAccount({role:'CUSTOMER',active:false})).toBe(false);expect(marketAccount(null)).toBe(false);});
 it('rejects expired OTPs and already redeemed OTPs',()=>{expect(recoveryState(valid,now,'otp')).toBe('ok');expect(recoveryState({...valid,expiresAt:now},now,'otp')).toBe('invalid');expect(recoveryState({...valid,ticketHash:'redeemed'},now,'otp')).toBe('invalid');});
 it('requires an unexpired recovery ticket',()=>{expect(recoveryState(valid,now,'ticket')).toBe('invalid');expect(recoveryState({...valid,ticketHash:'ticket',ticketExpiresAt:now},now,'ticket')).toBe('invalid');expect(recoveryState({...valid,ticketHash:'ticket',ticketExpiresAt:valid.expiresAt},now,'ticket')).toBe('ok');});
 it('enforces lockouts for both stages',()=>{const row={...valid,lockedUntil:valid.expiresAt};expect(recoveryState(row,now,'otp')).toBe('locked');expect(recoveryState(row,now,'ticket')).toBe('locked');});
 it('isolates enrollment and recovery codes and tickets',()=>{const phone='+243812345678',scope=recoveryScopes(phone);expect(equalDigest(digest('key',scope.otp,'1234'),digest('key','otp:'+phone,'1234'))).toBe(false);expect(equalDigest(digest('key',scope.ticket,'token'),digest('key','ticket:'+phone,'token'))).toBe(false);expect(equalDigest(digest('key',scope.otp,'1234'),digest('key',recoveryScopes('+243812345679').otp,'1234'))).toBe(false);});
});
