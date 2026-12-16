import { MAX_AMOUNT } from '../pricing/pricing.policy';
export const DISBURSEMENT_STATES=['RESERVED','INITIATING','PENDING','UNKNOWN','SUCCEEDED','FAILED','CANCELLED'];
export const terminal=(s:string)=>['SUCCEEDED','FAILED','CANCELLED'].includes(s);
export type WithdrawalTerms={fixedFee:bigint;minimum:bigint;maximum:bigint;dailyLimit:bigint};
export function withdrawalTermsValid(t:WithdrawalTerms){return t.fixedFee>=0n&&t.minimum>t.fixedFee&&t.maximum>=t.minimum&&t.dailyLimit>=t.maximum&&t.dailyLimit<=MAX_AMOUNT;}
export function withdrawalAmounts(gross:bigint,t:WithdrawalTerms,used:bigint){
 if(!withdrawalTermsValid(t)||gross<t.minimum||gross>t.maximum||used<0n||used+gross>t.dailyLimit)throw new Error('WITHDRAWAL_LIMIT');
 return {gross,fee:t.fixedFee,net:gross-t.fixedFee};
}
export function utcDay(now:Date){return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));}
