import { otpAvailable,otpScope,wrongOutcome,recipientPhone,canResolveIncident } from './delivery-confirmation.policy';
import { digest,equalDigest } from '../auth/auth.crypto';
import { OtpVerifyDto,IncidentDto } from './delivery-confirmation.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Delivery OTP policy',()=>{
 const now=new Date(),issue={state:'SENT',expiresAt:new Date(now.getTime()+300000),otpHash:'hash'};
 it('requires a sent, unexpired and unused challenge',()=>{expect(otpAvailable(issue,now,0)).toBe(true);for(const state of ['SENDING','FAILED','INVALIDATED','USED','LOCKED'])expect(otpAvailable({...issue,state},now,0)).toBe(false);expect(otpAvailable({...issue,expiresAt:now},now,0)).toBe(false);});
 it('does not reset the cumulative five-attempt budget on resend',()=>{expect(otpAvailable(issue,now,4)).toBe(true);expect(wrongOutcome(4)).toEqual({remaining:0,locked:true});expect(otpAvailable(issue,now,5)).toBe(false);});
 it('binds the hash to a specific mission and issuance',()=>{const a=digest('secret',otpScope('m','a'),'0123');expect(equalDigest(a,digest('secret',otpScope('m','a'),'0123'))).toBe(true);expect(equalDigest(a,digest('secret',otpScope('m','b'),'0123'))).toBe(false);expect(equalDigest(a,digest('secret',otpScope('n','a'),'0123'))).toBe(false);});
 it('uses the historical recipient only and refuses invalid phone values',()=>{expect(recipientPhone({recipientPhone:'+243812345678'})).toBe('+243812345678');expect(recipientPhone({phone:'+243812345678'})).toBeNull();expect(recipientPhone({recipientPhone:'0812345678'})).toBeNull();});
 it('requires a future dispute procedure for OTP lock',()=>{expect(canResolveIncident('OTP_LOCKED')).toBe(false);expect(canResolveIncident('GPS')).toBe(true);});
 it('validates four digits including leading zero and refuses user-created OTP_LOCKED',async()=>{const id='10000000-0000-4000-8000-000000000001',d={requestId:id,issueId:id,expectedRevision:5,code:'0123'};expect(await validate(plainToInstance(OtpVerifyDto,d))).toHaveLength(0);expect((await validate(plainToInstance(OtpVerifyDto,{...d,code:'123'}))).length).toBeGreaterThan(0);expect((await validate(plainToInstance(IncidentDto,{requestId:id,kind:'OTP_LOCKED',reason:'Invalid override'}))).length).toBeGreaterThan(0);});
});
