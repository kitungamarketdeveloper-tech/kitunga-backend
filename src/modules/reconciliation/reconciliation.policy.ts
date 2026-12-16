import { createHash } from 'node:crypto';
import { observedAmount,validProviderRef } from '../payments/payment.policy';
export type StatementLine={direction:string;providerReference:string;merchantId?:string;amount:string;occurredAt:string};
export type Statement={provider:string;currency:string;periodStart:string;periodEnd:string;complete:boolean;sourceReference:string;lines:StatementLine[]};
export function normalizeStatement(d:Statement,now=new Date()){
 const start=new Date(d.periodStart),end=new Date(d.periodEnd);
 if(!['mock','cinetpay','flexpaie'].includes(d.provider)||!['USD','CDF'].includes(d.currency)||typeof d.complete!=='boolean'||!validProviderRef(d.sourceReference)||!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start||+end-+start>31*86400000||end>now||!Array.isArray(d.lines)||d.lines.length>500)throw new Error('INVALID_STATEMENT');
 const keys=new Set<string>();
 const lines=d.lines.map(l=>{
  const date=new Date(l.occurredAt),amount=observedAmount(l.amount),key=l.direction+':'+l.providerReference;
  if(!['IN','OUT'].includes(l.direction)||!validProviderRef(l.providerReference)||amount===null||!Number.isFinite(+date)||date<start||date>=end||keys.has(key)||l.merchantId!==undefined&&!validProviderRef(l.merchantId))throw new Error('INVALID_STATEMENT_LINE');
  keys.add(key);return {direction:l.direction,providerReference:l.providerReference,merchantId:l.merchantId??null,amount:amount.toString(),occurredAt:date.toISOString()};
 }).sort((a,b)=>{const x=a.direction+':'+a.providerReference,y=b.direction+':'+b.providerReference;return x<y?-1:x>y?1:0;});
 const normalized={provider:d.provider,currency:d.currency,periodStart:start.toISOString(),periodEnd:end.toISOString(),complete:d.complete,sourceReference:d.sourceReference,lines};
 return {...normalized,payloadHash:createHash('sha256').update(JSON.stringify(normalized)).digest('hex')};
}
export type LocalMovement={id:string;currency:string;amount:bigint;state:string;providerReference:string|null;confirmedAt:Date|null;ledgerMatches:boolean};
export function compareLine(l:StatementLine,currency:string,local:LocalMovement|null,start:Date,end:Date){
 if(!local)return ['UNKNOWN_REFERENCE'];
 const codes:string[]=[];
 if(l.merchantId&&l.merchantId!==local.id)codes.push('MERCHANT_MISMATCH');
 if(l.amount!==local.amount.toString())codes.push('AMOUNT_MISMATCH');
 if(currency!==local.currency)codes.push('CURRENCY_MISMATCH');
 if(!(l.direction==='IN'?['CAPTURED','CAPTURED_REVIEW'].includes(local.state):local.state==='SUCCEEDED'))codes.push('STATUS_MISMATCH');
 else if(!local.ledgerMatches)codes.push('LEDGER_MISMATCH');
 if(local.confirmedAt&&(local.confirmedAt<start||local.confirmedAt>=end))codes.push('OUTSIDE_PERIOD');
 return codes;
}
