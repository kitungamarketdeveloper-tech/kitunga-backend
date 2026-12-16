import { MAX_AMOUNT } from '../pricing/pricing.policy';
export type Point=[number,number];
export function validRing(value:unknown):value is Point[]{
 if(!Array.isArray(value)||value.length<4||value.length>501)return false;
 if(!value.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>typeof n==='number'&&Number.isFinite(n))&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90))return false;
 const ring=value as Point[],a=ring[0],b=ring[ring.length-1],xs=ring.map(p=>p[0]);
 return a[0]===b[0]&&a[1]===b[1]&&new Set(ring.slice(0,-1).map(p=>p.join(','))).size>=3&&Math.max(...xs)-Math.min(...xs)<180;
}
export type FeeRule={fixedFee:bigint;perKmFee:bigint;minFee:bigint;maxFee:bigint|null;maxDistanceMeters:number};
export function validFeeRule(r:FeeRule){
 return [r.fixedFee,r.perKmFee,r.minFee,...(r.maxFee===null?[]:[r.maxFee])].every(v=>v>=0n&&v<=MAX_AMOUNT)&&(r.maxFee===null||r.maxFee>=r.minFee)&&Number.isInteger(r.maxDistanceMeters)&&r.maxDistanceMeters>=1&&r.maxDistanceMeters<=20000000;
}
export function calculateDelivery(r:FeeRule,meters:number){
 if(!validFeeRule(r)||!Number.isInteger(meters)||meters<0||meters>r.maxDistanceMeters)throw new Error('DISTANCE_OR_RULE_INVALID');
 let fee=r.fixedFee+(r.perKmFee*BigInt(meters)+999n)/1000n;
 if(fee<r.minFee)fee=r.minFee;
 if(r.maxFee!==null&&fee>r.maxFee)fee=r.maxFee;
 if(fee>MAX_AMOUNT)throw new Error('AMOUNT_LIMIT');
 return fee;
}
export function deliveryTotal(subtotal:bigint,fees:readonly bigint[]){
 const fee=fees.reduce((a,b)=>a+b,0n),total=subtotal+fee;
 if(!fees.length||fees.some(x=>x<0n)||subtotal<=0n||total>MAX_AMOUNT)throw new Error('AMOUNT_LIMIT');
 return {fee,total};
}
