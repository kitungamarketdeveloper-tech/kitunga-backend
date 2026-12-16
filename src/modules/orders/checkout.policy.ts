import { MAX_AMOUNT } from '../pricing/pricing.policy';
export const OPEN_CHECKOUT_STATES=['AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED'];
export const CHECKOUT_TTL_MS=15*60*1000;
export function humanReference(prefix:'KT'|'KTC',n:bigint){if(n<=0n)throw new Error('INVALID_SEQUENCE');return prefix+n.toString().padStart(8,'0');}
export function sameCheckoutRequest(old:{segment:string;currency:string;cartRevision:number;addressId:string},next:{segment:string;currency:string;expectedRevision:number;addressId:string}){
 return old.segment===next.segment&&old.currency===next.currency&&old.cartRevision===next.expectedRevision&&old.addressId===next.addressId;
}
export function checkoutStatus(row:{status:string;expiresAt:Date},now:Date){
 return OPEN_CHECKOUT_STATES.includes(row.status)&&row.expiresAt<=now?'EXPIRY_PENDING':row.status;
}
export function sumAmounts(items:readonly string[]){const amount=items.reduce((s,v)=>s+BigInt(v),0n);if(amount<=0n||amount>MAX_AMOUNT)throw new Error('AMOUNT_LIMIT');return amount;}
