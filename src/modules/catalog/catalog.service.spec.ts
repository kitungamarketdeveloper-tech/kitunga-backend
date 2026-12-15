import { CatalogService } from './catalog.service';
import { ForbiddenException, BadRequestException, ConflictException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import type { StorageService } from '../media/storage.service';
const dto={categoryId:'category',name:'Tomates',description:'Fraîches',origin:'Kinshasa',unit:'KG',imageIds:['image']};
function fixture(){
 const tx={ $queryRaw:jest.fn(),user:{findUnique:jest.fn().mockResolvedValue({active:true,role:'FARMER'})},category:{findFirst:jest.fn().mockResolvedValue({id:'category',allowedUnits:['KG']})},media:{count:jest.fn().mockResolvedValue(0)},product:{findFirst:jest.fn(),update:jest.fn(),create:jest.fn()},productImage:{createMany:jest.fn()} };
 const db={$transaction:jest.fn(async(fn:(t:typeof tx)=>unknown)=>fn(tx))};
 return {tx,svc:new CatalogService(db as unknown as PrismaService,{} as StorageService)};
}
describe('Catalogue — protections',()=>{
 it('refuse une unité non autorisée avant de consulter les médias',async()=>{const {tx,svc}=fixture();await expect(svc.save('u',{...dto,unit:'PLATEAU'})).rejects.toThrow('Unité non autorisée');expect(tx.media.count).not.toHaveBeenCalled();});
 it('refuse un acheteur',async()=>{const {tx,svc}=fixture();tx.user.findUnique.mockResolvedValue({active:true,role:'CUSTOMER'});await expect(svc.save('u',dto)).rejects.toBeInstanceOf(ForbiddenException);expect(tx.product.create).not.toHaveBeenCalled();});
 it('refuse une image non détenue',async()=>{const {tx,svc}=fixture();await expect(svc.save('u',dto)).rejects.toBeInstanceOf(BadRequestException);expect(tx.product.create).not.toHaveBeenCalled();});
 it('refuse une catégorie inactive',async()=>{const {tx,svc}=fixture();tx.category.findFirst.mockResolvedValue(null);await expect(svc.save('u',dto)).rejects.toBeInstanceOf(BadRequestException);});
 it('refuse la publication sans image',async()=>{const {tx,svc}=fixture();tx.product.findFirst.mockResolvedValue({blocked:false,category:{active:true,parent:null,allowedUnits:['KG']},images:[]});await expect(svc.activate('u','p',true)).rejects.toBeInstanceOf(ConflictException);expect(tx.product.update).not.toHaveBeenCalled();});
 it('refuse la publication d’un produit bloqué',async()=>{const {tx,svc}=fixture();tx.product.findFirst.mockResolvedValue({blocked:true,category:{active:true,parent:null},images:[{}]});await expect(svc.activate('u','p',true)).rejects.toBeInstanceOf(ConflictException);});
});
