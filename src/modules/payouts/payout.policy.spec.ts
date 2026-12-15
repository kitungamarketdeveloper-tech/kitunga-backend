import { destinationEligible,payoutOtpScope } from './payout.policy';
describe('Payout destination',()=>{
 const now=new Date(),d={userId:'u',status:'VERIFIED',profileRevision:2,protectedUntil:now,operator:{active:true}};
 it('requires own verified current destination and expired hold',()=>{expect(destinationEligible(d,'u',2,now)).toBe(true);expect(destinationEligible(d,'x',2,now)).toBe(false);expect(destinationEligible(d,'u',3,now)).toBe(false);expect(destinationEligible({...d,status:'PENDING'},'u',2,now)).toBe(false);expect(destinationEligible({...d,protectedUntil:new Date(now.getTime()+1)},'u',2,now)).toBe(false);expect(destinationEligible({...d,operator:{active:false}},'u',2,now)).toBe(false);});
 it('binds code to exact request, session and destination',()=>{expect(payoutOtpScope('a','u','s','p','MPESA')).not.toBe(payoutOtpScope('a','u','s','p','ORANGE_MONEY'));});
});
