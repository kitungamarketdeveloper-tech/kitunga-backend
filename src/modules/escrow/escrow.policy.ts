import { MAX_AMOUNT } from '../pricing/pricing.policy';
export type Allocation={orderId:string;gross:bigint;commission:bigint;net:bigint;deliveryFee:bigint};
export function allocationPlan(orders:readonly {id:string;subtotal:bigint;commission:{gross:bigint;commission:bigint;net:bigint;currency:string;segment:string}|null}[],legs:unknown,subtotal:bigint,fee:bigint,total:bigint,currency:string,segment:string):Allocation[]{
 if(!Array.isArray(legs)||!orders.length||orders.length!==legs.length||new Set(orders.map(o=>o.id)).size!==orders.length||total<=0n||total>MAX_AMOUNT||subtotal+fee!==total)throw new Error('INVALID_ALLOCATION');
 const fees=new Map<string,bigint>();
 for(const l of legs){
  if(!l||typeof l.orderId!=='string'||typeof l.fee!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(l.fee)||fees.has(l.orderId))throw new Error('INVALID_DELIVERY_LEG');
  const value=BigInt(l.fee);if(value>MAX_AMOUNT)throw new Error('INVALID_DELIVERY_FEE');fees.set(l.orderId,value);
 }
 const plan=orders.map(o=>{
  const c=o.commission,deliveryFee=fees.get(o.id);
  if(!c||c.currency!==currency||c.segment!==segment||c.gross!==o.subtotal||c.gross<=0n||c.commission<0n||c.net<0n||c.net+c.commission!==c.gross||deliveryFee===undefined)throw new Error('INVALID_COMMISSION_SNAPSHOT');
  return {orderId:o.id,gross:c.gross,commission:c.commission,net:c.net,deliveryFee};
 });
 if(plan.reduce((s,p)=>s+p.gross,0n)!==subtotal||plan.reduce((s,p)=>s+p.deliveryFee,0n)!==fee)throw new Error('ALLOCATION_TOTAL_MISMATCH');
 return plan;
}
