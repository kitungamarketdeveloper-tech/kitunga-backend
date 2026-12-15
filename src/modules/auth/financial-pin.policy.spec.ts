import { financialAmount,financialPinScope,financialOtpScope,financialState,grantMatches } from './financial-pin.policy';
import { farmerPasswordScope } from './farmer-auth.policy';
describe('Financial PIN policy',()=>{
 const now=new Date(),intent={intentId:'i',destinationId:'d',amountMinor:5000n,currency:'USD'},row={...intent,userId:'u',sessionId:'s',expiresAt:new Date(now.getTime()+120000),consumedAt:null};
 it('validates canonical integer amounts',()=>{expect(financialAmount('5000')).toBe(5000n);for(const a of ['0','01','-1','1.5','1e3','9000000000000001'])expect(()=>financialAmount(a)).toThrow();});
 it('binds authorization to exact intent, amount, currency and destination',()=>{expect(grantMatches(row,'u','s',intent,now)).toBe(true);for(const v of [{intentId:'other'},{destinationId:'other'},{amountMinor:5001n},{currency:'CDF'}])expect(grantMatches(row,'u','s',{...intent,...v},now)).toBe(false);});
 it('rejects foreign, expired and consumed grants',()=>{expect(grantMatches(row,'x','s',intent,now)).toBe(false);expect(grantMatches(row,'u','x',intent,now)).toBe(false);expect(grantMatches({...row,expiresAt:now},'u','s',intent,now)).toBe(false);expect(grantMatches({...row,consumedAt:now},'u','s',intent,now)).toBe(false);});
 it('separates login and financial secrets and challenge purposes',()=>{expect(financialPinScope('u')).not.toBe(farmerPasswordScope('u'));expect(financialOtpScope('u','s','p','SETUP')).not.toBe(financialOtpScope('u','s','p','RECOVERY'));});
 it('enforces challenge expiry and lockout',()=>{expect(financialState({...row,lockedUntil:null},now)).toBe('ok');expect(financialState({...row,expiresAt:now,lockedUntil:null},now)).toBe('invalid');expect(financialState({...row,lockedUntil:row.expiresAt},now)).toBe('locked');});
});
