import { MediaBindingService } from './media-binding.service';
import { allowedRole,validFile,maxBytes,cleanupEligible } from './media.policy';
import { storageConfig } from './storage.config';
import type { PrismaService } from '../../database/prisma.service';
import type { StorageService } from './storage.service';
describe('Media bindings and storage safeguards',()=>{
 const i={userId:'u',role:'CUSTOMER',sessionId:'s',phone:'+243812345678'};
 function fixture(){
  const tx={$queryRaw:jest.fn().mockResolvedValue([]),user:{findUnique:jest.fn().mockResolvedValue({id:'u',active:true,role:'CUSTOMER',permissions:[]})},session:{findUnique:jest.fn().mockResolvedValue({userId:'u',revokedAt:null,expiresAt:new Date(Date.now()+60000)})},media:{findFirst:jest.fn().mockResolvedValue(null)},mediaBinding:{upsert:jest.fn(),findFirst:jest.fn().mockResolvedValue(null),findMany:jest.fn().mockResolvedValue([])},category:{findFirst:jest.fn().mockResolvedValue(null)}};
  const db={...tx,$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)},storage={url:jest.fn().mockResolvedValue('signed')};
  return {tx,storage,svc:new MediaBindingService(db as unknown as PrismaService,storage as unknown as StorageService)};
 }
 it('limits publication uploads to administrators and preserves KYC segregation',()=>{expect(allowedRole('ADMIN','BANNER')).toBe(true);expect(allowedRole('FARMER','CATEGORY')).toBe(false);expect(validFile('BANNER',Buffer.from('%PDF-1.7'),'application/pdf')).toBe(false);expect(maxBytes('PROFILE')).toBe(2097152);});
 it('rejects a foreign or wrong-purpose profile image',async()=>{const {tx,svc}=fixture();await expect(svc.bindProfile(i,'m')).rejects.toThrow();expect(tx.media.findFirst).toHaveBeenCalledWith({where:expect.objectContaining({id:'m',ownerId:'u',purpose:'PROFILE',status:'READY'})});expect(tx.mediaBinding.upsert).not.toHaveBeenCalled();});
 it('requires catalog permission before publication',async()=>{const {tx,svc}=fixture();await expect(svc.bindBanner(i,'b',{mediaId:'m',position:0,active:true})).rejects.toThrow();expect(tx.mediaBinding.upsert).not.toHaveBeenCalled();});
 it('does not issue a public URL for an inactive or missing category',async()=>{const {storage,svc}=fixture();await expect(svc.categoryImage('c')).rejects.toThrow();expect(storage.url).not.toHaveBeenCalled();});
 it('queries only active READY banner images',async()=>{const {tx,svc}=fixture();expect(await svc.banners()).toEqual([]);expect(tx.mediaBinding.findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({kind:'BANNER',active:true,audience:{in:['ALL','B2C']},AND:expect.any(Array),media:{purpose:'BANNER',status:'READY'}})}));});
 it('limits cleanup eligibility to abandoned uploads and deletion retries',()=>{const now=new Date();expect(cleanupEligible('READY',new Date(0),now)).toBe(false);expect(cleanupEligible('PENDING',now,now)).toBe(false);expect(cleanupEligible('PENDING',new Date(now.getTime()-3600000),now)).toBe(true);expect(cleanupEligible('DELETING',now,now)).toBe(true);});
 it('keeps tenant ID and separate private bucket names in configuration',()=>{const env={STORAGE_PROVIDER:'s3',S3_ENDPOINT:'https://eu2.contabostorage.com',S3_REGION:'eu2',S3_TENANT_ID:'tenant-test',S3_ACCESS_KEY_ID:'test',S3_SECRET_ACCESS_KEY:'test',S3_MEDIA_BUCKET:'kitunga-media',S3_KYC_BUCKET:'kitunga-kyc'};expect(storageConfig(env)?.tenantId).toBe('tenant-test');expect(()=>storageConfig({...env,S3_KYC_BUCKET:'kitunga-media'})).toThrow();});
});

import { BannerMediaDto } from './media-binding.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
it('validates explicit banner audience and timezone-aware publication dates',async()=>{
 const base={mediaId:'10000000-0000-4000-8000-000000000001',position:1,active:true,audience:'B2B',startsAt:'2026-12-15T12:00:00+01:00'};
 expect(await validate(plainToInstance(BannerMediaDto,base))).toHaveLength(0);
 expect((await validate(plainToInstance(BannerMediaDto,{...base,startsAt:'2026-12-15T12:00:00'}))).length).toBeGreaterThan(0);
 expect((await validate(plainToInstance(BannerMediaDto,{...base,audience:'ADMIN'}))).length).toBeGreaterThan(0);
});
