import { createHash,createHmac,timingSafeEqual } from 'node:crypto';
import { MAX_AMOUNT } from '../pricing/pricing.policy';
export const PAYMENT_STATES=['INITIATING','PENDING','UNKNOWN','FAILED','CAPTURED','CAPTURED_REVIEW'];
export type ProviderResult={state:'PENDING'|'FAILED'|'SUCCESS'|'UNKNOWN';paymentId:string;providerReference?:string;currency?:string;amount?:string};
export type WebhookEnvelope={eventId:string;paymentId:string;timestamp:number};
export function envelopeHash(provider:string,e:WebhookEnvelope){return createHash('sha256').update(JSON.stringify([provider,e.eventId,e.paymentId,e.timestamp])).digest('hex');}
export function webhookSignature(secret:string,provider:string,e:WebhookEnvelope){return createHmac('sha256',secret).update(JSON.stringify([provider,e.eventId,e.paymentId,e.timestamp])).digest('hex');}
export function validWebhook(secret:string|undefined,provider:string,e:WebhookEnvelope,signature:string|undefined,now=Date.now()){
 if(!secret||secret.length<32||!signature||!/^[0-9a-f]{64}$/.test(signature)||!Number.isSafeInteger(e.timestamp)||Math.abs(Math.floor(now/1000)-e.timestamp)>300)return false;
 return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(webhookSignature(secret,provider,e),'hex'));
}
export function validProviderRef(v:unknown):v is string{return typeof v==='string'&&v.length>=1&&v.length<=128&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);}
export function observedAmount(v:unknown){return typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&BigInt(v)<=MAX_AMOUNT?BigInt(v):null;}
export function verifiedMatch(p:{id:string;currency:string;amount:bigint;providerReference:string|null},r:ProviderResult){
 return r.paymentId===p.id&&validProviderRef(r.providerReference)&&(!p.providerReference||r.providerReference===p.providerReference)&&r.currency===p.currency&&observedAmount(r.amount)===p.amount;
}
export function isCaptured(state:string){return state==='CAPTURED'||state==='CAPTURED_REVIEW';}
