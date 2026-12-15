import { CatalogService } from './catalog.service';
import type { PrismaService } from '../../database/prisma.service';
import type { StorageService } from '../media/storage.service';
describe('Category administration',()=>{
 const cat={id:'c',code:'FRUITS',name:'Fruits',description:null,position:20,allowedUnits:['KG','SAC','CAGEOT'],active:true,parentId:null,parent:null};
 const dto={name:'Fruits frais',position:10,allowedUnits:['KG','CAGEOT']};
 function fixture(){
  const tx={$queryRaw:jest.fn(),user:{findUnique:jest.fn().mockResolvedValue({role:'ADMIN',active:true,superAdmin:true,permissions:[]})},category:{findUnique:jest.fn().mockResolvedValue(cat),findMany:jest.fn().mockResolvedValue([cat]),update:jest.fn().mockResolvedValue({...cat,...dto}),create:jest.fn()},product:{findMany:jest.fn().mockResolvedValue([{unit:'KG'}])},priceVersion:{findMany:jest.fn().mockResolvedValue([])},accessAudit:{create:jest.fn()},mediaBinding:{findMany:jest.fn().mockResolvedValue([{targetId:'c',mediaId:'m'}])}};
  const db={...tx,$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  return {tx,svc:new CatalogService(db as unknown as PrismaService,{} as StorageService)};
 }
 it('rejects removing a unit used by an active price',async()=>{const {svc,tx}=fixture();tx.priceVersion.findMany.mockResolvedValue([{saleUnit:'SAC'}]);await expect(svc.updateCategory('a','c',dto)).rejects.toThrow('encore utilisée');expect(tx.category.update).not.toHaveBeenCalled();});
 it('rejects removing a product stock unit even if unpublished',async()=>{const {svc,tx}=fixture();tx.product.findMany.mockResolvedValue([{unit:'SAC'}]);await expect(svc.updateCategory('a','c',dto)).rejects.toThrow();expect(tx.category.update).not.toHaveBeenCalled();});
 it('allows a safe change with audit',async()=>{const {svc,tx}=fixture();await svc.updateCategory('a','c',dto);expect(tx.category.update).toHaveBeenCalled();expect(tx.accessAudit.create).toHaveBeenCalled();});
 it('lists ordered categories with media references without generating expiring URLs',async()=>{const {svc,tx}=fixture();const rows=await svc.categories();expect(rows[0]).toMatchObject({effectiveActive:true,imageMediaId:'m',imagePath:'/api/v1/catalog/categories/c/image'});expect(tx.category.findMany).toHaveBeenCalledWith(expect.objectContaining({orderBy:[{position:'asc'},{name:'asc'},{id:'asc'}]}));});
 it('rejects subcategories below the second level',async()=>{const {svc,tx}=fixture();tx.category.findUnique.mockResolvedValue({...cat,parentId:'parent'});await expect(svc.createCategory('a',{code:'SUB',name:'Sub',parentId:'c',allowedUnits:['KG']})).rejects.toThrow('Deux niveaux');expect(tx.category.create).not.toHaveBeenCalled();});
});
