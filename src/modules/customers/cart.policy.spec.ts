import { cartCalculation,cartTotal,packageIdentity,sameRevision,stockDemand,stockEnough } from './cart.policy';
import { CartLineDto,CartRevisionDto } from './cart.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Cart policy',()=>{
 const tiers=[{minQuantity:2,unitAmount:4000},{minQuantity:3,unitAmount:3800}];
 it('applies volume discount to the entire requested quantity',()=>{expect(cartCalculation(tiers,3,20)).toEqual({calculation:{quantity:3,stockQuantity:60,unitAmount:'3800',totalAmount:'11400',tierMinQuantity:3},issue:null});expect(cartCalculation(tiers,1,20).issue).toBe('MINIMUM_QUANTITY');});
 it('counts different capacities against the same product stock',()=>{const d=stockDemand([{productId:'p',quantity:3,stockPerSale:20},{productId:'p',quantity:1,stockPerSale:50}]);expect(d.get('p')).toBe(110n);expect(stockEnough(d.get('p')!,100)).toBe(false);expect(stockEnough(d.get('p')!,110)).toBe(true);});
 it('uses exact integer arithmetic and rejects an overflowing total',()=>{expect(cartTotal(['11400','9000'])).toBe('20400');expect(cartTotal(['9000000000000000','1'])).toBeNull();});
 it('distinguishes packaging capacity and requires current cart revision',()=>{expect(packageIdentity({productId:'p',saleUnit:'SAC',stockPerSale:20})).not.toBe(packageIdentity({productId:'p',saleUnit:'SAC',stockPerSale:50}));expect(sameRevision(1,0)).toBe(false);expect(sameRevision(1,1)).toBe(true);});
 it('validates context, revision and absolute quantity',async()=>{const d={priceId:'10000000-0000-4000-8000-000000000001',quantity:3,expectedRevision:0};expect(await validate(plainToInstance(CartLineDto,d))).toHaveLength(0);expect((await validate(plainToInstance(CartLineDto,{...d,quantity:0}))).length).toBeGreaterThan(0);expect((await validate(plainToInstance(CartRevisionDto,{segment:'ADMIN'}))).length).toBeGreaterThan(0);});
});
