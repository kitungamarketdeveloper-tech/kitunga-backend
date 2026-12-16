import { validRing,validFeeRule,calculateDelivery,deliveryTotal } from './delivery.policy';
describe('Delivery pricing',()=>{
 const r={fixedFee:200n,perKmFee:50n,minFee:300n,maxFee:1000n,maxDistanceMeters:30000};
 it('requires a closed finite WGS84 ring',()=>{expect(validRing([[15,-4],[16,-4],[16,-5],[15,-4]])).toBe(true);expect(validRing([[15,-4],[16,-4],[16,-5],[15,-5]])).toBe(false);expect(validRing([[181,0],[16,-4],[16,-5],[181,0]])).toBe(false);});
 it('uses exact minor-unit arithmetic and rounds the distance component up',()=>{expect(calculateDelivery(r,5001)).toBe(451n);expect(calculateDelivery(r,0)).toBe(300n);expect(calculateDelivery(r,30000)).toBe(1000n);});
 it('rejects distance beyond coverage even when fee is capped',()=>{expect(()=>calculateDelivery(r,30001)).toThrow();expect(validFeeRule({...r,maxFee:299n})).toBe(false);});
 it('supports fixed and explicitly free delivery',()=>{expect(calculateDelivery({...r,fixedFee:0n,perKmFee:0n,minFee:0n,maxFee:null},100)).toBe(0n);expect(calculateDelivery({...r,perKmFee:0n},100)).toBe(300n);});
 it('aggregates separate Farmer legs and bounds total',()=>{expect(deliveryTotal(18200n,[300n,450n])).toEqual({fee:750n,total:18950n});expect(()=>deliveryTotal(9000000000000000n,[1n])).toThrow();});
});
