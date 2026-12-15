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
  const id=randomUUID(),key=`${purpose.toLowerCase()}/${id}${normalized.mime==='image/webp'?'.webp':''}`,bucket=this.storage.bucket(purpose);
  // Reserve metadata before the external write so abandoned objects can be reconciled.
  await this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`media:${identity.userId}`},0))`;
   const u=await tx.user.findUnique({where:{id:identity.userId},include:{permissions:true}});
   if(!u?.active||u.role!==identity.role||!allowedRole(u.role,purpose)||(['CATEGORY','BANNER'].includes(purpose)&&!can(u,'catalog.manage'))||(purpose==='OPERATOR_LOGO'&&!can(u,'payment.operators.manage')))throw new ForbiddenException();
   if(purpose==='KYC'&&u.role==='CUSTOMER'&&!await tx.customerProfile.findFirst({where:{userId:u.id,businessName:{not:null},businessType:{not:null}}}))throw new ForbiddenException('Déclarer une organisation');
   if(await tx.media.count({where:{ownerId:identity.userId,status:{not:'DELETED'}}})>=100)throw new ConflictException('Quota de fichiers atteint');
   const volume=await tx.media.aggregate({where:{ownerId:identity.userId,status:{not:'DELETED'}},_sum:{size:true}});if((volume._sum.size??0)+normalized.buffer.length>MEDIA_QUOTA_BYTES)throw new ConflictException('Quota volumétrique atteint');
   if(await tx.media.count({where:{ownerId:identity.userId,status:'PENDING'}})>=3)throw new ConflictException('Trop de transferts en attente');
   await tx.media.create({data:{id,ownerId:identity.userId,purpose,bucket,key,mime:normalized.mime,size:normalized.buffer.length,sha256:createHash('sha256').update(normalized.buffer).digest('hex'),status:'PENDING'}});
  });
  await this.storage.put(bucket,key,normalized.buffer,normalized.mime);
  const ready=await this.db.media.updateMany({where:{id,status:'PENDING'},data:{status:'READY'}});
  if(ready.count!==1){await this.storage.remove(bucket,key);throw new ConflictException('Transfert expiré');}
  return this.db.media.findUniqueOrThrow({where:{id},select:view});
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
