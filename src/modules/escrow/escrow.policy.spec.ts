import { allocationPlan } from './escrow.policy';
describe('Per-order escrow allocation',()=>{
 const orders=[{id:'a',subtotal:1000n,commission:{gross:1000n,commission:60n,net:940n,currency:'USD',segment:'B2C'}},{id:'b',subtotal:2000n,commission:{gross:2000n,commission:110n,net:1890n,currency:'USD',segment:'B2C'}}];
 const legs=[{orderId:'a',fee:'300'},{orderId:'b',fee:'400'}];
 const plan=(o=orders,l:unknown=legs)=>allocationPlan(o,l,3000n,700n,3700n,'USD','B2C');
 it('preserves each farmer allocation and exact delivery fee',()=>expect(plan()).toEqual([{orderId:'a',gross:1000n,commission:60n,net:940n,deliveryFee:300n},{orderId:'b',gross:2000n,commission:110n,net:1890n,deliveryFee:400n}]));
 it('rejects missing, duplicated or changed fee legs',()=>{expect(()=>plan(orders,[legs[0]])).toThrow();expect(()=>plan(orders,[legs[0],legs[0]])).toThrow();expect(()=>plan(orders,[legs[0],{...legs[1],fee:'399'}])).toThrow();});
 it('rejects invalid commission context or arithmetic',()=>{expect(()=>plan([{...orders[0],commission:{...orders[0].commission,currency:'CDF'}},orders[1]])).toThrow();expect(()=>plan([{...orders[0],commission:{...orders[0].commission,net:941n}},orders[1]])).toThrow();});
 it('allows an explicitly configured zero net or zero delivery fee without rounding',()=>expect(allocationPlan([{id:'a',subtotal:100n,commission:{gross:100n,commission:100n,net:0n,currency:'CDF',segment:'B2B'}}],[{orderId:'a',fee:'0'}],100n,0n,100n,'CDF','B2B')[0].net).toBe(0n));
});
