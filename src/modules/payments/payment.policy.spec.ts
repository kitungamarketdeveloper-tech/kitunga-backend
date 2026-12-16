import { validWebhook,webhookSignature,verifiedMatch,observedAmount,isCaptured } from './payment.policy';
import { ConfiguredPaymentProvider } from './payment.provider';
import type { Environment } from '../../config/environment';
describe('Payment verification',()=>{
 const secret='s'.repeat(32),now=Date.now(),e={eventId:'e',paymentId:'p',timestamp:Math.floor(now/1000)};
 it('checks HMAC, identity, provider and timestamp',()=>{const s=webhookSignature(secret,'mock',e);expect(validWebhook(secret,'mock',e,s,now)).toBe(true);expect(validWebhook(secret,'mock',{...e,paymentId:'other'},s,now)).toBe(false);expect(validWebhook(secret,'mock',e,s,now+301000)).toBe(false);expect(validWebhook(secret,'cinetpay',e,s,now)).toBe(false);});
 it('requires exact provider reference, merchant id, currency and amount',()=>{const p={id:'p',currency:'USD',amount:1000n,providerReference:'r'},r={state:'SUCCESS' as const,paymentId:'p',providerReference:'r',currency:'USD',amount:'1000'};expect(verifiedMatch(p,r)).toBe(true);for(const patch of [{amount:'999'},{currency:'CDF'},{providerReference:'other'},{paymentId:'other'}])expect(verifiedMatch(p,{...r,...patch})).toBe(false);});
 it('does not parse noninteger or excessive amounts',()=>{expect(observedAmount('10.00')).toBeNull();expect(observedAmount('9000000000000001')).toBeNull();expect(observedAmount('0')).toBeNull();expect(observedAmount('100')).toBe(100n);expect(isCaptured('CAPTURED_REVIEW')).toBe(true);});
 it('never fabricates successful live payments',async()=>{const p=new ConfiguredPaymentProvider({nodeEnv:'test',paymentProvider:'mock'} as Environment);expect(await p.check('p',null)).toEqual({state:'PENDING',paymentId:'p'});const disabled=new ConfiguredPaymentProvider({nodeEnv:'production',paymentProvider:'mock'} as Environment);expect(disabled.enabled).toBe(false);await expect(disabled.check('p',null)).rejects.toThrow();});
});
