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
