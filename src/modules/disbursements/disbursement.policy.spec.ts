import { withdrawalAmounts,withdrawalTermsValid,utcDay,terminal } from './disbursement.policy';
import { ConfiguredDisbursementProvider } from './disbursement.provider';
import type { Environment } from '../../config/environment';
describe('Disbursements',()=>{
 const terms={fixedFee:20n,minimum:100n,maximum:1000n,dailyLimit:2000n};
 it('reserves gross and pays exact net',()=>expect(withdrawalAmounts(500n,terms,0n)).toEqual({gross:500n,fee:20n,net:480n}));
 it('enforces min, max and daily limit',()=>{expect(()=>withdrawalAmounts(99n,terms,0n)).toThrow();expect(()=>withdrawalAmounts(1001n,terms,0n)).toThrow();expect(()=>withdrawalAmounts(500n,terms,1501n)).toThrow();expect(withdrawalAmounts(500n,terms,1500n).net).toBe(480n);});
 it('requires positive net and sensible bounds',()=>{expect(withdrawalTermsValid({...terms,fixedFee:100n})).toBe(false);expect(withdrawalTermsValid({...terms,dailyLimit:999n})).toBe(false);expect(utcDay(new Date('2026-12-16T22:00:00Z')).toISOString()).toBe('2026-12-16T00:00:00.000Z');});
 it('keeps ambiguous outcomes nonterminal and disables mock in production',async()=>{expect(terminal('UNKNOWN')).toBe(false);expect(terminal('FAILED')).toBe(true);const p=new ConfiguredDisbursementProvider({paymentProvider:'mock',nodeEnv:'test'} as Environment);expect(await p.check('x',null)).toEqual({paymentId:'x',state:'PENDING'});expect(new ConfiguredDisbursementProvider({paymentProvider:'mock',nodeEnv:'production'} as Environment).enabled).toBe(false);});
});
