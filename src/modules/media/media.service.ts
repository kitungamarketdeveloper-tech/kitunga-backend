import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from './storage.service';
import { allowedRole, validFile,MEDIA_QUOTA_BYTES, type Purpose } from './media.policy';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { optimizeImage } from './image-optimization';
export type UploadFile={buffer:Buffer;mimetype:string;size:number};
const view={id:true,purpose:true,mime:true,size:true,createdAt:true} as const;
@Injectable()
export class MediaService {
 constructor(private readonly db:PrismaService,private readonly storage:StorageService){}
 async upload(identity:AuthRequest['identity'],purpose:Purpose,file:UploadFile|undefined){
  if(!allowedRole(identity.role,purpose))throw new ForbiddenException();
  if(!file||!validFile(purpose,file.buffer,file.mimetype))throw new BadRequestException('Format ou taille de fichier invalide');
  const normalized=await optimizeImage(purpose,file.buffer,file.mimetype);
  const sha256=createHash('sha256').update(normalized.buffer).digest('hex');
  const id=randomUUID(),key=`${purpose.toLowerCase()}/${id}${normalized.mime==='image/webp'?'.webp':''}`,bucket=this.storage.bucket(purpose);
  // Reserve metadata before the external write so abandoned objects can be reconciled.
  const existing=await this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`media:${identity.userId}`},0))`;
   const u=await tx.user.findUnique({where:{id:identity.userId},include:{permissions:true}});
   if(!u?.active||u.role!==identity.role||!allowedRole(u.role,purpose)||(['CATEGORY','BANNER'].includes(purpose)&&!can(u,'catalog.manage'))||(purpose==='OPERATOR_LOGO'&&!can(u,'payment.operators.manage')))throw new ForbiddenException();
   if(purpose==='KYC'&&u.role==='CUSTOMER'&&!await tx.customerProfile.findFirst({where:{userId:u.id,businessName:{not:null},businessType:{not:null}}}))throw new ForbiddenException('Déclarer une organisation');
   // Serialize the lookup and reservation under the existing owner lock.
   // Evidence always keeps its own immutable record.
   if(purpose!=='KYC'){
    const match={ownerId:identity.userId,purpose,sha256};
    const ready=await tx.media.findFirst({
     where:{...match,status:'READY'},select:view,orderBy:[{createdAt:'asc'},{id:'asc'}],
    });
    if(ready)return ready;
    if(await tx.media.findFirst({where:{...match,status:'PENDING'},select:{id:true}}))
     throw new ConflictException('Import de cette image déjà en cours');
   }
   if(await tx.media.count({where:{ownerId:identity.userId,status:{not:'DELETED'}}})>=100)throw new ConflictException('Quota de fichiers atteint');
   const volume=await tx.media.aggregate({where:{ownerId:identity.userId,status:{not:'DELETED'}},_sum:{size:true}});if((volume._sum.size??0)+normalized.buffer.length>MEDIA_QUOTA_BYTES)throw new ConflictException('Quota volumétrique atteint');
   if(await tx.media.count({where:{ownerId:identity.userId,status:'PENDING'}})>=3)throw new ConflictException('Trop de transferts en attente');
   await tx.media.create({data:{id,ownerId:identity.userId,purpose,bucket,key,mime:normalized.mime,size:normalized.buffer.length,sha256,status:'PENDING'}});
  });
  if(existing)return {...existing,reused:true};
  try{
   await this.storage.put(bucket,key,normalized.buffer,normalized.mime);
  }catch(error){
   // The worker cleans up even if the remote write succeeded before a timeout.
   await this.db.media.updateMany({where:{id,status:'PENDING'},data:{status:'DELETING'}});
   throw error;
  }
  const ready=await this.db.media.updateMany({where:{id,status:'PENDING'},data:{status:'READY'}});
  if(ready.count!==1){await this.storage.remove(bucket,key);throw new ConflictException('Transfert expiré');}
  return {...await this.db.media.findUniqueOrThrow({where:{id},select:view}),reused:false};
 }
 async library(identity:AuthRequest['identity']){
  const user=await this.db.user.findUnique({where:{id:identity.userId},include:{permissions:true}});
  if(!user?.active||user.role!==identity.role)throw new ForbiddenException();
  const purposes:Purpose[]=['PROFILE'];
  if(user.role==='FARMER')purposes.push('PRODUCT');
  if(can(user,'catalog.manage'))purposes.push('CATEGORY','BANNER');
  if(can(user,'payment.operators.manage'))purposes.push('OPERATOR_LOGO');
  const items=await this.db.media.findMany({
   where:{ownerId:identity.userId,status:'READY',purpose:{in:purposes},mime:{in:['image/jpeg','image/png','image/webp']}},
   select:{...view,bucket:true,key:true,_count:{select:{bindings:true,operatorLogos:true,productImages:true}}},
   orderBy:[{createdAt:'desc'},{id:'desc'}],take:100,
  });
  return Promise.all(items.map(async ({bucket,key,_count,...item})=>({
   ...item,uses:_count.bindings+_count.operatorLogos+_count.productImages,
   url:await this.storage.url(bucket,key,true),expiresIn:60,
  })));
 }
 async list(ownerId:string){return this.db.media.findMany({where:{ownerId,status:'READY'},select:view,orderBy:[{createdAt:'desc'},{id:'desc'}],take:100});}
 private async owned(ownerId:string,id:string){const m=await this.db.media.findFirst({where:{id,ownerId,status:'READY'}});if(!m)throw new NotFoundException();return m;}
 async download(ownerId:string,id:string){const m=await this.owned(ownerId,id);return {url:await this.storage.url(m.bucket,m.key),expiresIn:60};}
 async kycDownload(actorId:string,requestId:string,documentId?:string){
  const actor=await this.db.user.findUnique({where:{id:actorId},include:{permissions:true}});if(!actor||!can(actor,'kyc.read'))throw new ForbiddenException();
  const request=await this.db.kycRequest.findUnique({where:{id:requestId}});if(!request)throw new NotFoundException();
  if(!documentId&&request.policyVersion>=2)throw new NotFoundException('Préciser le justificatif');
  const doc=documentId?await this.db.kycDocument.findFirst({where:{id:documentId,requestId}}):null;
  if(documentId&&!doc)throw new NotFoundException();
  const m=await this.db.media.findFirst({where:{id:doc?.mediaId??request.evidenceReference,ownerId:request.userId,purpose:'KYC',status:'READY'}});if(!m)throw new NotFoundException();
  await this.db.accessAudit.create({data:{actorId,targetId:request.userId,action:'KYC_MEDIA_ACCESS',details:{requestId,documentId:doc?.id??null,mediaId:m.id}}});
  return {url:await this.storage.url(m.bucket,m.key),expiresIn:60};
 }
 async remove(ownerId:string,id:string){
  const m=await this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`media:${ownerId}`},0))`;
   const row=await tx.media.findFirst({where:{id,ownerId,status:{in:['READY','DELETING']}}});if(!row)throw new NotFoundException();
   if(row.purpose==='KYC')throw new ConflictException('Pièce KYC soumise à conservation administrative');
   if(await tx.mobileMoneyOperator.count({where:{logoId:id}}))throw new ConflictException('Logo opérateur associé');
   if(await tx.mediaBinding.count({where:{mediaId:id}}))throw new ConflictException('Média associé à une publication ou un profil');
   if(await tx.productImage.count({where:{mediaId:id}}))throw new ConflictException('Image associée à un produit');
   await tx.media.updateMany({where:{id,ownerId,status:'READY'},data:{status:'DELETING'}});return row;
  });
  await this.storage.remove(m.bucket,m.key);
  await this.db.media.update({where:{id},data:{status:'DELETED'}});
 }
}
