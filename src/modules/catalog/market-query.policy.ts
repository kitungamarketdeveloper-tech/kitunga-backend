import { MAX_AMOUNT } from '../pricing/pricing.policy';
export function searchTerms(search?:string){
 return (search??'').trim().split(/\s+/u).filter(Boolean).slice(0,8);
}
export function containsPattern(text:string){return '%'+text.replace(/[\\%_]/g,s=>'\\'+s)+'%';}
export function validPriceRange(min?:string,max?:string){
 try{const a=min===undefined?0n:BigInt(min),b=max===undefined?MAX_AMOUNT:BigInt(max);return a>=0n&&b<=MAX_AMOUNT&&a<=b;}catch{return false;}
}
