import { customerSegments, validBusinessPair } from './customer.policy';
describe('Customer policy',()=>{
 it('allows household mode',()=>expect(customerSegments(null)).toEqual(['B2C']));
 it('allows both modes for declared businesses',()=>expect(customerSegments('Restaurant')).toEqual(['B2C','B2B']));
 it('requires both business fields or neither',()=>{
  expect(validBusinessPair(null,null)).toBe(true);
  expect(validBusinessPair('Restaurant','RESTAURANT')).toBe(true);
  expect(validBusinessPair('Restaurant',null)).toBe(false);
  expect(validBusinessPair(null,'RESTAURANT')).toBe(false);
 });
});
