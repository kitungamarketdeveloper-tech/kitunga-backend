export const CURRENCIES=['USD','CDF'] as const;
export const SEGMENTS=['B2C','B2B'] as const;
export const MAX_QUANTITY=2_000_000_000;
export const MAX_AMOUNT=9_000_000_000_000_000n;
export type Tier={minQuantity:number;unitAmount:string};
export function validateTiers(tiers:Tier[]){
 if(!tiers.length||tiers.length>20)throw new Error('INVALID_TIERS');
 let quantity=0, amount=MAX_AMOUNT+1n;
 for(const t of tiers){if(!Number.isInteger(t.minQuantity)||t.minQuantity<=quantity||t.minQuantity>MAX_QUANTITY||!/^([1-9][0-9]{0,15})$/.test(t.unitAmount))throw new Error('INVALID_TIER');const next=BigInt(t.unitAmount);if(next>MAX_AMOUNT||next>amount)throw new Error('INVALID_AMOUNT');quantity=t.minQuantity;amount=next;}
}
export function calculate(tiers:Tier[],quantity:number,stockPerSale:number){
 validateTiers(tiers);
 if(!Number.isInteger(quantity)||quantity<1||!Number.isInteger(stockPerSale)||stockPerSale<1||quantity>MAX_QUANTITY||stockPerSale>MAX_QUANTITY)throw new Error('INVALID_QUANTITY');
 const stock=BigInt(quantity)*BigInt(stockPerSale);if(stock>BigInt(MAX_QUANTITY))throw new Error('STOCK_LIMIT');
 const tier=[...tiers].reverse().find(t=>t.minQuantity<=quantity);if(!tier)throw new Error('MINIMUM_QUANTITY');
 const total=BigInt(tier.unitAmount)*BigInt(quantity);if(total>MAX_AMOUNT)throw new Error('AMOUNT_LIMIT');
 return {quantity,stockQuantity:Number(stock),unitAmount:tier.unitAmount,totalAmount:total.toString(),tierMinQuantity:tier.minQuantity};
}

export type PackageIdentity={segment:string;currency:string;saleUnit:string;stockPerSale:number};
export function packageKey(p:PackageIdentity){return [p.segment,p.currency,p.saleUnit,p.stockPerSale].join(':');}
export function distinctPackages(items:readonly PackageIdentity[]){return items.length>0&&items.length<=50&&new Set(items.map(packageKey)).size===items.length;}
export function validCapacity(stockUnit:string,saleUnit:string,factor:number){
 return Number.isSafeInteger(factor)&&factor>=1&&factor<=MAX_QUANTITY&&(stockUnit!==saleUnit||factor===1);
}
export function readTiers(value:unknown):Tier[]{
 if(!Array.isArray(value))throw new Error('INVALID_TIERS');
 const tiers=value.map(t=>({minQuantity:t.minQuantity,unitAmount:String(t.unitAmount)}));validateTiers(tiers);return tiers;
}
export function offerAvailability(tiers:Tier[],factor:number,available:number){
 validateTiers(tiers);const minQuantity=tiers[0].minQuantity,maxQuantity=Math.max(0,Math.floor(available/factor));
 return {minQuantity,maxQuantity,purchasable:maxQuantity>=minQuantity};
}
export function summarizeQuotes(lines:readonly {priceId:string;productId:string;segment:string;currency:string;stockQuantity:number;totalAmount:string;available:number}[]){
 if(!lines.length||lines.length>50||new Set(lines.map(l=>l.priceId)).size!==lines.length)throw new Error('INVALID_QUOTE_LINES');
 const {segment,currency}=lines[0];let total=0n;
 const products=new Map<string,{quantity:number;available:number}>();
 for(const l of lines){
  if(l.segment!==segment||l.currency!==currency)throw new Error('MIXED_SEGMENT_OR_CURRENCY');
  total+=BigInt(l.totalAmount);if(total>MAX_AMOUNT)throw new Error('AMOUNT_LIMIT');
  const old=products.get(l.productId);const quantity=(old?.quantity??0)+l.stockQuantity;
  const available=Math.min(old?.available??l.available,l.available);
  if(quantity>available||quantity>MAX_QUANTITY)throw new Error('STOCK_LIMIT');
  products.set(l.productId,{quantity,available});
 }
 return {segment,currency,totalAmount:total.toString(),stockRequirements:[...products].map(([productId,p])=>({productId,stockQuantity:p.quantity}))};
}
