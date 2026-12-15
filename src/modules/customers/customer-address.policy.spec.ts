import { addressComplete,addressView,deliverySnapshot,mergeProfile,validCoordinatePair } from './customer.policy';
import { CustomerAddressDto,CustomerProfileDto } from './customers.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Customer profile and addresses',()=>{
 const profile={displayName:'Jean',firstName:null,lastName:null,email:'a@example.com',businessName:'Restaurant',businessType:'RESTAURANT',language:'fr'};
 const row={id:'a',customerId:'u',label:'Maison',city:'Kinshasa',commune:'Gombe',neighborhood:'Quartier',street:'Avenue A',parcelNumber:'12B',recipientName:'Destinataire',recipientPhone:'+243812345678',instructions:null,landmark:null,latitude:null,longitude:null};
 it('retains omitted personal and professional values',()=>{expect(mergeProfile({displayName:'Nouveau'},profile)).toEqual({...profile,displayName:'Nouveau'});});
 it('allows explicit clearing and name fallback',()=>{expect(mergeProfile({email:null,businessName:null,businessType:null},profile)).toEqual({...profile,email:null,businessName:null,businessType:null});expect(mergeProfile({firstName:'Jean',lastName:'Kabongo'},null).displayName).toBe('Jean Kabongo');});
 it('requires both coordinates or neither, including zero',()=>{expect(validCoordinatePair(null,null)).toBe(true);expect(validCoordinatePair(0,0)).toBe(true);expect(validCoordinatePair(1,null)).toBe(false);expect(validCoordinatePair(91,20)).toBe(false);expect(validCoordinatePair(NaN,0)).toBe(false);});
 it('identifies incomplete legacy addresses without inventing data',()=>{expect(addressView(row).complete).toBe(true);expect(addressView(row).hasCoordinates).toBe(false);expect(addressComplete({...row,recipientPhone:null})).toBe(false);expect(()=>deliverySnapshot({...row,city:null})).toThrow();});
 it('copies the recipient rather than the account and remains detached from later address edits',()=>{const original={...row};const s=deliverySnapshot(original);original.street='Nouvelle avenue';expect(s.street).toBe('Avenue A');expect(s.recipientPhone).toBe(row.recipientPhone);expect(s).not.toHaveProperty('customerId');});
 it('validates the required address fields and optional email',async()=>{const {id,customerId,...address}=row;expect(await validate(plainToInstance(CustomerAddressDto,address))).toHaveLength(0);expect((await validate(plainToInstance(CustomerAddressDto,{...address,recipientPhone:'123'}))).length).toBeGreaterThan(0);expect((await validate(plainToInstance(CustomerAddressDto,{...address,city:'  '}))).length).toBeGreaterThan(0);expect(await validate(plainToInstance(CustomerProfileDto,{displayName:'Jean',email:null}))).toHaveLength(0);expect((await validate(plainToInstance(CustomerProfileDto,{email:'invalid'}))).length).toBeGreaterThan(0);});
});
