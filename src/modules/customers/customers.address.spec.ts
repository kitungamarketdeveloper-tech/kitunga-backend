import { CustomersService } from './customers.service';
import type { PrismaService } from '../../database/prisma.service';
describe('Address ownership and defaults',()=>{
 const dto={label:'Maison',city:'Kinshasa',commune:'Gombe',neighborhood:'Quartier',street:'Avenue A',parcelNumber:'12B',recipientName:'Jean',recipientPhone:'+243812345678'};
 function fixture(){
  const tx={$queryRaw:jest.fn().mockResolvedValue([]),user:{findUnique:jest.fn().mockResolvedValue({role:'CUSTOMER',active:true})},customerProfile:{findUnique:jest.fn().mockResolvedValue({userId:'u'})},customerAddress:{findFirst:jest.fn().mockResolvedValue(null),count:jest.fn().mockResolvedValue(0),create:jest.fn().mockImplementation(async ({data})=>({id:'new',...data})),update:jest.fn(),delete:jest.fn(),updateMany:jest.fn()}};
  const db={...tx,$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  return {tx,svc:new CustomersService(db as unknown as PrismaService)};
 }
 it('returns not found for another account and does not modify its address',async()=>{const {tx,svc}=fixture();await expect(svc.update('u','foreign',dto)).rejects.toThrow('Adresse introuvable');expect(tx.customerAddress.findFirst).toHaveBeenCalledWith({where:{id:'foreign',customerId:'u'}});expect(tx.customerAddress.update).not.toHaveBeenCalled();});
 it('sets the first address as default without assigning artificial GPS',async()=>{const {tx,svc}=fixture();const a=await svc.add('u',dto);expect(a.isDefault).toBe(true);expect(a.latitude).toBeNull();expect(a.longitude).toBeNull();expect(tx.customerAddress.create).toHaveBeenCalledWith({data:expect.objectContaining({customerId:'u',isDefault:true})});});
 it('rejects a partial coordinate pair and enforces the 20-address limit',async()=>{const {tx,svc}=fixture();await expect(svc.add('u',{...dto,latitude:1})).rejects.toThrow('Fournir les deux coordonnées');tx.customerAddress.count.mockResolvedValue(20);await expect(svc.add('u',dto)).rejects.toThrow('Maximum de 20');expect(tx.customerAddress.create).not.toHaveBeenCalled();});
 it('assigns a new default when the old default is deleted',async()=>{const {tx,svc}=fixture();tx.customerAddress.findFirst.mockResolvedValueOnce({id:'old',isDefault:true}).mockResolvedValueOnce({id:'next'});await svc.remove('u','old');expect(tx.customerAddress.delete).toHaveBeenCalledWith({where:{id:'old'}});expect(tx.customerAddress.update).toHaveBeenCalledWith({where:{id:'next'},data:{isDefault:true}});});
 it('rejects non-customer roles before accessing addresses',async()=>{const {tx,svc}=fixture();tx.user.findUnique.mockResolvedValue({role:'FARMER',active:true});await expect(svc.add('u',dto)).rejects.toThrow();expect(tx.customerAddress.create).not.toHaveBeenCalled();});
});
