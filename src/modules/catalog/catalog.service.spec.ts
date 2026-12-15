import { CatalogService } from './catalog.service';
import { ForbiddenException, BadRequestException, ConflictException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import type { StorageService } from '../media/storage.service';
const dto={categoryId:'category',name:'Tomates',description:'Fraîches',origin:'Kinshasa',unit:'KG',imageIds:['image']};
function fixture(){
 const tx={ $queryRaw:jest.fn(),user:{findUnique:jest.fn().mockResolvedValue({active:true,role:'FARMER'})},category:{findFirst:jest.fn().mockResolvedValue({id:'category',allowedUnits:['KG']})},media:{count:jest.fn().mockResolvedValue(0)},product:{findFirst:jest.fn(),update:jest.fn(),create:jest.fn()},productImage:{createMany:jest.fn()},partnerProfile:{findUnique:jest.fn().mockResolvedValue({revision:2,catalogEligible:false})},kycRequest:{findFirst:jest.fn()},accessAudit:{create:jest.fn()} };
 const db={$transaction:jest.fn(async(fn:(t:typeof tx)=>unknown)=>fn(tx))};
 return {tx,svc:new CatalogService(db as unknown as PrismaService,{} as StorageService)};
}
describe('Catalogue — protections',()=>{
 it('refuse une unité non autorisée avant de consulter les médias',async()=>{const {tx,svc}=fixture();await expect(svc.save('u',{...dto,unit:'PLATEAU'})).rejects.toThrow('Unité non autorisée');expect(tx.media.count).not.toHaveBeenCalled();});
 it('refuse un acheteur',async()=>{const {tx,svc}=fixture();tx.user.findUnique.mockResolvedValue({active:true,role:'CUSTOMER'});await expect(svc.save('u',dto)).rejects.toBeInstanceOf(ForbiddenException);expect(tx.product.create).not.toHaveBeenCalled();});
 it('refuse une image non détenue',async()=>{const {tx,svc}=fixture();await expect(svc.save('u',dto)).rejects.toBeInstanceOf(BadRequestException);expect(tx.product.create).not.toHaveBeenCalled();});
 it('refuse une catégorie inactive',async()=>{const {tx,svc}=fixture();tx.category.findFirst.mockResolvedValue(null);await expect(svc.save('u',dto)).rejects.toBeInstanceOf(BadRequestException);});
 it('refuse la publication sans image',async()=>{const {tx,svc}=fixture();tx.product.findFirst.mockResolvedValue({blocked:false,unit:'KG',category:{active:true,parent:null,allowedUnits:['KG']},images:[]});await expect(svc.activate('u','p',true)).rejects.toBeInstanceOf(ConflictException);expect(tx.product.update).not.toHaveBeenCalled();});
 it('refuse la publication d’un produit bloqué',async()=>{const {tx,svc}=fixture();tx.product.findFirst.mockResolvedValue({blocked:true,category:{active:true,parent:null},images:[{}]});await expect(svc.activate('u','p',true)).rejects.toBeInstanceOf(ConflictException);});
});

describe('Publication KYC',()=>{
 const image={media:{ownerId:'u',purpose:'PRODUCT',status:'READY',mime:'image/webp'}};
 const p={id:'p',farmerId:'u',active:false,blocked:false,publishedAt:null,unit:'KG',category:{active:true,parent:null,allowedUnits:['KG']},images:[image]};
 it('refuse plus de cinq images avant les écritures',async()=>{const {svc,tx}=fixture();await expect(svc.save('u',{...dto,imageIds:['a','b','c','d','e','f']})).rejects.toThrow('Maximum de cinq');expect(tx.product.create).not.toHaveBeenCalled();});
 it('refuse publication sans conformité KYC courante',async()=>{const {svc,tx}=fixture();tx.product.findFirst.mockResolvedValue(p);await expect(svc.activate('u','p',true)).rejects.toThrow('KYC producteur courant');expect(tx.product.update).not.toHaveBeenCalled();});
 it('refuse une ancienne révision KYC même si le marqueur est positif',async()=>{const {svc,tx}=fixture();tx.product.findFirst.mockResolvedValue(p);tx.partnerProfile.findUnique.mockResolvedValue({revision:2,catalogEligible:true});tx.kycRequest.findFirst.mockResolvedValue(null);await expect(svc.activate('u','p',true)).rejects.toThrow('KYC producteur courant');expect(tx.kycRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{userId:'u',role:'FARMER',revision:2,policyVersion:2,status:'APPROVED'}}));});
 it('publie explicitement un produit conforme et journalise la décision',async()=>{const {svc,tx}=fixture();tx.product.findFirst.mockResolvedValue(p);tx.partnerProfile.findUnique.mockResolvedValue({revision:2,catalogEligible:true});tx.kycRequest.findFirst.mockResolvedValue({id:'kyc'});tx.product.update.mockResolvedValue({...p,active:true,publishedAt:new Date(),images:[{mediaId:'m',position:0}]});expect((await svc.activate('u','p',true)).publicationStatus).toBe('PUBLISHED');expect(tx.product.update).toHaveBeenCalledWith(expect.objectContaining({data:{active:true,publishedAt:expect.any(Date)}}));expect(tx.accessAudit.create).toHaveBeenCalled();});
 it('refuse les images appartenant à un autre producteur',async()=>{const {svc,tx}=fixture();tx.product.findFirst.mockResolvedValue({...p,images:[{media:{...image.media,ownerId:'other'}}]});await expect(svc.activate('u','p',true)).rejects.toThrow('Produit non publiable');expect(tx.partnerProfile.findUnique).not.toHaveBeenCalled();});
});
