import { calculate,validateTiers } from './pricing.policy';
const tiers=[{minQuantity:1,unitAmount:'250'},{minQuantity:10,unitAmount:'200'}];
describe('Pricing policy',()=>{
 it('applies retail tier',()=>expect(calculate(tiers,3,1).totalAmount).toBe('750'));
 it('applies volume tier to all units',()=>expect(calculate(tiers,10,1).totalAmount).toBe('2000'));
 it('converts a crate to stock units',()=>expect(calculate(tiers,2,20).stockQuantity).toBe(40));
 it('rejects below minimum',()=>expect(()=>calculate([{minQuantity:5,unitAmount:'100'}],4,1)).toThrow());
 it('rejects fractional quantities',()=>expect(()=>calculate(tiers,1.5,1)).toThrow());
 it('rejects unordered tiers',()=>expect(()=>validateTiers([...tiers].reverse())).toThrow());
 it('rejects increasing amounts',()=>expect(()=>validateTiers([{minQuantity:1,unitAmount:'10'},{minQuantity:2,unitAmount:'11'}])).toThrow());
 it('rejects fractional amounts',()=>expect(()=>validateTiers([{minQuantity:1,unitAmount:'1.5'}])).toThrow());
 it('rejects total overflow',()=>expect(()=>calculate([{minQuantity:1,unitAmount:'9000000000000000'}],2,1)).toThrow());
 it('rejects stock overflow',()=>expect(()=>calculate(tiers,2000000000,2)).toThrow());
 it('preserves integer precision',()=>expect(calculate([{minQuantity:1,unitAmount:'1234567890123456'}],3,1).totalAmount).toBe('3703703670370368'));
});

import { distinctPackages,validCapacity,offerAvailability,summarizeQuotes } from './pricing.policy';
describe('Package pricing',()=>{
 const p={segment:'B2B',currency:'USD',saleUnit:'SAC',stockPerSale:20};
 it('allows separate capacities but rejects the same commercial identity twice',()=>{expect(distinctPackages([p,{...p,stockPerSale:50}])).toBe(true);expect(distinctPackages([p,p])).toBe(false);});
 it('requires an explicit positive conversion and factor one for the same unit',()=>{expect(validCapacity('KG','SAC',20)).toBe(true);expect(validCapacity('KG','KG',20)).toBe(false);expect(validCapacity('KG','SAC',0.5)).toBe(false);});
 it('computes minimum and available whole packages',()=>{expect(offerAvailability([{minQuantity:3,unitAmount:'3800'}],20,59)).toEqual({minQuantity:3,maxQuantity:2,purchasable:false});});
 const line={priceId:'a',productId:'p',segment:'B2B',currency:'USD',stockQuantity:60,totalAmount:'11400',available:100};
 it('aggregates stock shared by different packages',()=>{expect(summarizeQuotes([line,{...line,priceId:'b',stockQuantity:40,totalAmount:'8000'}])).toMatchObject({totalAmount:'19400',stockRequirements:[{productId:'p',stockQuantity:100}]});expect(()=>summarizeQuotes([line,{...line,priceId:'b',stockQuantity:41}])).toThrow('STOCK_LIMIT');});
 it('rejects mixed currencies, segments and duplicate lines',()=>{expect(()=>summarizeQuotes([line,line])).toThrow();expect(()=>summarizeQuotes([line,{...line,priceId:'b',currency:'CDF'}])).toThrow();expect(()=>summarizeQuotes([line,{...line,priceId:'b',segment:'B2C'}])).toThrow();});
 it('rejects aggregate money overflow',()=>{expect(()=>summarizeQuotes([{...line,totalAmount:'9000000000000000'},{...line,priceId:'b',productId:'q',totalAmount:'1'}])).toThrow('AMOUNT_LIMIT');});
});
