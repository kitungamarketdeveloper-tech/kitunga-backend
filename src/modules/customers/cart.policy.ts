import { calculate,readTiers,MAX_AMOUNT,MAX_QUANTITY } from '../pricing/pricing.policy';
export const MAX_CART_LINES=50;
export function sameRevision(actual:number,expected:number){return Number.isInteger(expected)&&actual===expected;}
export function packageIdentity(p:{productId:string;saleUnit:string;stockPerSale:number}){return [p.productId,p.saleUnit,p.stockPerSale].join(':');}
export function stockDemand(lines:readonly {productId:string;quantity:number;stockPerSale:number}[]){
 const demand=new Map<string,bigint>();
 for(const l of lines)demand.set(l.productId,(demand.get(l.productId)??0n)+BigInt(l.quantity)*BigInt(l.stockPerSale));
 return demand;
}
export function cartCalculation(tiers:unknown,quantity:number,stockPerSale:number){
 try{return {calculation:calculate(readTiers(tiers),quantity,stockPerSale),issue:null};}
 catch(e){return {calculation:null,issue:e instanceof Error&&e.message==='MINIMUM_QUANTITY'?'MINIMUM_QUANTITY':'INVALID_QUANTITY_OR_AMOUNT'};}
}
export function stockEnough(demand:bigint,available:number){return demand<=BigInt(MAX_QUANTITY)&&demand<=BigInt(available);}
export function cartTotal(amounts:readonly string[]){const sum=amounts.reduce((a,b)=>a+BigInt(b),0n);return sum<=MAX_AMOUNT?sum.toString():null;}
