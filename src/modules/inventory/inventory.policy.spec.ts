import { nextBalance, stockStatus } from './inventory.policy';
describe('Inventory policy',()=>{
 it('reserves within physical stock',()=>expect(nextBalance({physical:10,reserved:2},0,8)).toEqual({physical:10,reserved:10}));
 it('rejects over-reservation',()=>expect(()=>nextBalance({physical:10,reserved:2},0,9)).toThrow());
 it('rejects adjustments below reserved',()=>expect(()=>nextBalance({physical:10,reserved:8},-3,0)).toThrow());
 it('consumes both balances',()=>expect(nextBalance({physical:10,reserved:8},-8,-8)).toEqual({physical:2,reserved:0}));
 it('releases only reserved balance',()=>expect(nextBalance({physical:10,reserved:8},0,-8)).toEqual({physical:10,reserved:0}));
 it('rejects fractional quantities',()=>expect(()=>nextBalance({physical:10,reserved:0},0,0.5)).toThrow());
 it('classifies stock levels',()=>{expect(stockStatus(0,2)).toBe('OUT_OF_STOCK');expect(stockStatus(2,2)).toBe('LOW');expect(stockStatus(3,2)).toBe('AVAILABLE');});
});

import { orderedReservations,canSettle } from './inventory.policy';
describe('Reservation transaction policy',()=>{
 const now=new Date('2026-12-15T12:00:00Z'),expiresAt=new Date(now.getTime()+60000);
 const a={productId:'b',reference:'a',quantity:1,expiresAt},b={productId:'a',reference:'b',quantity:2,expiresAt};
 it('orders product locks deterministically without changing caller array',()=>{expect(orderedReservations([a,b],now)).toEqual([b,a]);expect(orderedReservations([a,b],now)[0]).toBe(b);});
 it('rejects duplicate references, empty batches and elapsed expiry',()=>{expect(()=>orderedReservations([a,a],now)).toThrow();expect(()=>orderedReservations([],now)).toThrow();expect(()=>orderedReservations([{...a,expiresAt:now}],now)).toThrow();});
 it('allows only one terminal transition and idempotent retry',()=>{expect(canSettle('ACTIVE',expiresAt,'CONSUME',now)).toBe('APPLY');expect(canSettle('ACTIVE',now,'CONSUME',now)).toBe('CONFLICT');expect(canSettle('ACTIVE',expiresAt,'EXPIRE',now)).toBe('CONFLICT');expect(canSettle('ACTIVE',now,'EXPIRE',now)).toBe('APPLY');expect(canSettle('CONSUMED',now,'CONSUME',now)).toBe('REPLAY');expect(canSettle('RELEASED',now,'CONSUME',now)).toBe('CONFLICT');});
});
