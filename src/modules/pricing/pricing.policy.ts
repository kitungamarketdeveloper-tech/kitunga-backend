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
