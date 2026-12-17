import { ConflictException } from '@nestjs/common';
import sharp from 'sharp';
import { MediaService } from './media.service';
import type { PrismaService } from '../../database/prisma.service';
import type { StorageService } from './storage.service';

const who={userId:'u',sessionId:'s',role:'FARMER',phone:''};
function fixture(){
 const media={
   findFirst:jest.fn(),findMany:jest.fn(),count:jest.fn().mockResolvedValue(0),
   aggregate:jest.fn().mockResolvedValue({_sum:{size:0}}),create:jest.fn(),
   updateMany:jest.fn().mockResolvedValue({count:1}),findUniqueOrThrow:jest.fn().mockResolvedValue({id:'new'}),
 };
 const tx={media,$queryRaw:jest.fn(),user:{findUnique:jest.fn().mockResolvedValue({id:'u',role:'FARMER',active:true,permissions:[]})}};
 const db={...tx,$transaction:(fn:(t:typeof tx)=>unknown)=>fn(tx)} as unknown as PrismaService;
 const storage={bucket:()=> 'private',put:jest.fn(),url:jest.fn().mockResolvedValue('signed')};
 return {media,storage,tx,svc:new MediaService(db,storage as unknown as StorageService)};
}
async function image(){
 const buffer=await sharp({create:{width:4,height:4,channels:3,background:'green'}}).png().toBuffer();
 return {buffer,mimetype:'image/png',size:buffer.length};
}
test('matches optimized bytes under the same owner and purpose before quotas',async()=>{
 const {media,storage,svc}=fixture();
 const file=await image();
 await svc.upload(who,'PRODUCT',file);
 const {sha256,mime}=media.create.mock.calls[0][0].data;
 expect(mime).toBe('image/webp');
 media.findFirst.mockResolvedValue({id:'existing'});
 media.count.mockResolvedValue(100);
 expect(await svc.upload(who,'PRODUCT',file)).toEqual({id:'existing',reused:true});
 expect(media.findFirst.mock.calls.at(-1)[0].where).toEqual({ownerId:'u',purpose:'PRODUCT',sha256,status:'READY'});
 expect(storage.put).toHaveBeenCalledTimes(1);
 expect(media.create).toHaveBeenCalledTimes(1);
});
test('a concurrent reservation prevents a second upload',async()=>{
 const {media,storage,svc}=fixture();
 media.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({id:'pending'});
 await expect(svc.upload(who,'PRODUCT',await image())).rejects.toThrow(ConflictException);
 expect(storage.put).not.toHaveBeenCalled();
});
test('KYC originals stay independent',async()=>{
 const {media,svc}=fixture();
 await svc.upload(who,'KYC',await image());
 expect(media.findFirst).not.toHaveBeenCalled();
 expect(media.create.mock.calls[0][0].data.mime).toBe('image/png');
});
test('failed transfers become eligible for cleanup',async()=>{
 const {media,storage,svc}=fixture();
 storage.put.mockRejectedValue(new Error('storage'));
 await expect(svc.upload(who,'PRODUCT',await image())).rejects.toThrow('storage');
 expect(media.updateMany.mock.calls[0][0].data.status).toBe('DELETING');
});
test('library restricts scope, counts uses and omits storage identifiers',async()=>{
 const {svc,media}=fixture();
 media.findMany.mockResolvedValue([{id:'pic',key:'x',bucket:'b',_count:{bindings:0,operatorLogos:0,productImages:2}}]);
 expect(await svc.library(who)).toEqual([{id:'pic',uses:2,url:'signed',expiresIn:60}]);
 expect(media.findMany.mock.calls[0][0].where).toMatchObject({ownerId:'u',status:'READY',purpose:{in:['PROFILE','PRODUCT']}});
});
