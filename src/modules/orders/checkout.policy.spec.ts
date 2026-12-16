import { checkoutStatus,humanReference,sameCheckoutRequest,sumAmounts } from './checkout.policy';
import { CheckoutDto } from './checkout.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Checkout policy',()=>{
 const old={segment:'B2C',currency:'USD',cartRevision:2,addressId:'a'},next={segment:'B2C',currency:'USD',expectedRevision:2,addressId:'a'};
 it('generates unique sequence references without truncating larger numbers',()=>{expect(humanReference('KT',1n)).toBe('KT00000001');expect(humanReference('KTC',100000000n)).toBe('KTC100000000');expect(()=>humanReference('KT',0n)).toThrow();});
 it('binds an idempotency key to the exact cart context revision and address',()=>{expect(sameCheckoutRequest(old,next)).toBe(true);expect(sameCheckoutRequest(old,{...next,addressId:'b'})).toBe(false);expect(sameCheckoutRequest(old,{...next,expectedRevision:3})).toBe(false);});
 it('distinguishes expiry pending from completed release',()=>{const now=new Date();expect(checkoutStatus({status:'AWAITING_DELIVERY_QUOTE',expiresAt:now},now)).toBe('EXPIRY_PENDING');expect(checkoutStatus({status:'EXPIRED',expiresAt:now},now)).toBe('EXPIRED');});
 it('sums exact money and rejects invalid bounds',()=>{expect(sumAmounts(['8000','9000'])).toBe(17000n);expect(()=>sumAmounts([])).toThrow();expect(()=>sumAmounts(['9000000000000000','1'])).toThrow();});
 it('requires address and request identifiers and a revision, rejects client price overrides',async()=>{const id='10000000-0000-4000-8000-000000000001',d={addressId:id,requestId:id,expectedRevision:1};expect(await validate(plainToInstance(CheckoutDto,d))).toHaveLength(0);expect((await validate(plainToInstance(CheckoutDto,{...d,totalAmount:0}),{whitelist:true,forbidNonWhitelisted:true})).length).toBeGreaterThan(0);expect((await validate(plainToInstance(CheckoutDto,{...d,addressId:'bad'}))).length).toBeGreaterThan(0);});
});
