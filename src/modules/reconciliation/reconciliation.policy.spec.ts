import { normalizeStatement,compareLine } from './reconciliation.policy';
describe('Reconciliation policy',()=>{
 const line={direction:'IN',providerReference:'r',merchantId:'p',amount:'100',occurredAt:'2026-01-01T12:00:00Z'};
 const input={provider:'mock',currency:'USD',periodStart:'2026-01-01T00:00:00Z',periodEnd:'2026-01-02T00:00:00Z',complete:false,sourceReference:'s',lines:[line]};
 const now=new Date('2026-01-03T00:00:00Z'),start=new Date(input.periodStart),end=new Date(input.periodEnd);
 const local={id:'p',currency:'USD',amount:100n,state:'CAPTURED',providerReference:'r',confirmedAt:new Date(line.occurredAt),ledgerMatches:true};
 it('normalizes order and hashes the entire statement',()=>{const lines=[line,{...line,providerReference:'other'}];expect(normalizeStatement({...input,lines},now).payloadHash).toBe(normalizeStatement({...input,lines:lines.reverse()},now).payloadHash);expect(normalizeStatement({...input,complete:true},now).payloadHash).not.toBe(normalizeStatement(input,now).payloadHash);});
 it('rejects duplicate references in one direction and invalid periods or amounts',()=>{expect(()=>normalizeStatement({...input,lines:[line,line]},now)).toThrow();expect(()=>normalizeStatement({...input,periodEnd:'2026-02-03T00:00:00Z'},now)).toThrow();expect(()=>normalizeStatement({...input,lines:[{...line,amount:'1.00'}]},now)).toThrow();expect(()=>normalizeStatement({...input,lines:[{...line,occurredAt:input.periodEnd}]},now)).toThrow();});
 it('matches exact successful booked movement and reports unknown references',()=>{expect(compareLine(line,'USD',local,start,end)).toEqual([]);expect(compareLine(line,'USD',null,start,end)).toEqual(['UNKNOWN_REFERENCE']);});
 it('distinguishes amount, currency, identity, status, ledger and period anomalies',()=>{expect(compareLine(line,'CDF',{...local,id:'other',amount:99n,ledgerMatches:false,confirmedAt:end},start,end)).toEqual(['MERCHANT_MISMATCH','AMOUNT_MISMATCH','CURRENCY_MISMATCH','LEDGER_MISMATCH','OUTSIDE_PERIOD']);expect(compareLine(line,'USD',{...local,state:'UNKNOWN'},start,end)).toEqual(['STATUS_MISMATCH']);});
});
