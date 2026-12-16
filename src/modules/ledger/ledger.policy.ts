import { createHash } from 'node:crypto';
import { MAX_AMOUNT,CURRENCIES } from '../pricing/pricing.policy';
export const ACCOUNT_KINDS=['PSP_CLEARING','BANK_CASH','CUSTOMER_ESCROW','CUSTOMER_REFUND_PENDING','FARMER_AVAILABLE','FARMER_ESCROW','FARMER_PAYOUT_PENDING','FARMER_DISPUTED','RIDER_PAYABLE','PLATFORM_COMMISSION_REVENUE','DELIVERY_REVENUE','PAYOUT_FEE_REVENUE','PSP_FEE_EXPENSE','RIDER_EXPENSE'] as const;
export type AccountKind=typeof ACCOUNT_KINDS[number];
export const SOURCE_TYPES=['PAYMENT_CAPTURE','ESCROW_ALLOCATE','ESCROW_RELEASE','REFUND','FARMER_PAYOUT_RESERVE','FARMER_PAYOUT_SETTLE','FARMER_PAYOUT_RESTORE','REFUND_RESERVE','REFUND_RESTORE','RIDER_ACCRUAL','RIDER_SETTLEMENT','PSP_SETTLEMENT','PSP_FEE','DISPUTE_HOLD','DISPUTE_RELEASE','REVERSAL'] as const;
export type SourceType=typeof SOURCE_TYPES[number];
export type Side='DEBIT'|'CREDIT';
export type LedgerLine={accountId:string;side:Side;amount:bigint};
export type JournalInput={currency:string;sourceType:SourceType;sourceId:string;memo:string;entries:readonly LedgerLine[];reversalOfId?:string};
export function validCurrency(c:string){return (CURRENCIES as readonly string[]).includes(c);}
export function accountDefinition(kind:AccountKind){
 if(!(ACCOUNT_KINDS as readonly string[]).includes(kind))throw new Error('INVALID_ACCOUNT_KIND');
 const scope=kind.startsWith('FARMER_')||kind==='RIDER_PAYABLE'?'OWNER':kind.startsWith('CUSTOMER_')?'CHECKOUT':'PLATFORM';
 const normalSide:Side=['PSP_CLEARING','BANK_CASH','PSP_FEE_EXPENSE','RIDER_EXPENSE'].includes(kind)?'DEBIT':'CREDIT';
 return {scope,normalSide,nonnegative:!kind.endsWith('_REVENUE')&&!kind.endsWith('_EXPENSE')};
}
export function naturalBalance(side:string,debit:bigint,credit:bigint){return side==='DEBIT'?debit-credit:credit-debit;}
export function normalizeJournal(input:JournalInput){
 const memo=input.memo.trim();
 if(!validCurrency(input.currency)||!(SOURCE_TYPES as readonly string[]).includes(input.sourceType)||!input.sourceId||input.sourceId.trim()!==input.sourceId||input.sourceId.length>128||memo.length<5||memo.length>500||(input.sourceType==='REVERSAL')!==!!input.reversalOfId||input.reversalOfId&&input.sourceId!==input.reversalOfId)throw new Error('INVALID_JOURNAL');
 if(input.entries.length<2||input.entries.length>100||new Set(input.entries.map(e=>e.accountId)).size!==input.entries.length)throw new Error('INVALID_ENTRIES');
 let debit=0n,credit=0n;
 for(const e of input.entries){
  if(!e.accountId||typeof e.amount!=='bigint'||e.amount<=0n||e.amount>MAX_AMOUNT||!['DEBIT','CREDIT'].includes(e.side))throw new Error('INVALID_ENTRY');
  if(e.side==='DEBIT')debit+=e.amount;else credit+=e.amount;
 }
 if(debit!==credit||debit>MAX_AMOUNT)throw new Error('UNBALANCED_JOURNAL');
 const entries=[...input.entries].sort((a,b)=>a.accountId<b.accountId?-1:a.accountId>b.accountId?1:0);
 const payloadHash=createHash('sha256').update(JSON.stringify([input.currency,input.sourceType,input.sourceId,memo,input.reversalOfId??null,entries.map(e=>[e.accountId,e.side,e.amount.toString()])])).digest('hex');
 return {...input,memo,entries,payloadHash};
}
