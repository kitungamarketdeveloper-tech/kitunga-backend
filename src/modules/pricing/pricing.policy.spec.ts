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
