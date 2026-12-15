import { offerAvailability,readTiers,validCapacity } from '../pricing/pricing.policy';
export const MAX_FAVORITES=500;
type Offer={id:string;segment:string;currency:string;stockUnit:string;saleUnit:string;stockPerSale:number;tiers:unknown;current:boolean};
export function favoriteOffers<T extends Offer>(prices:readonly T[],unit:string,allowedUnits:readonly string[],available:number,segment:string,currency:string){
 if(!allowedUnits.includes(unit))return [];
 return prices.filter(p=>p.current&&p.segment===segment&&p.currency===currency&&p.stockUnit===unit&&allowedUnits.includes(p.saleUnit)&&validCapacity(unit,p.saleUnit,p.stockPerSale)).map(p=>({...p,...offerAvailability(readTiers(p.tiers),p.stockPerSale,available)}));
}
export function favoriteAvailability(offers:readonly {purchasable:boolean}[],eligible:boolean){
 const hasStock=offers.some(p=>p.purchasable);
 return {status:!offers.length?'NO_OFFER':hasStock?'AVAILABLE':'OUT_OF_STOCK',purchasable:hasStock&&eligible,segmentEligible:eligible};
}
export function favoriteDisplayPrice(offers:readonly {tiers:unknown;purchasable:boolean}[]){
 const stocked=offers.filter(o=>o.purchasable),candidates=stocked.length?stocked:offers;
 let min:bigint|null=null;
 for(const p of candidates){const v=BigInt(readTiers(p.tiers)[0].unitAmount);if(min===null||v<min)min=v;}
 return min?.toString()??null;
}
