import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { businessComplete,businessView,currentReview } from './business.policy';
import { can } from '../roles/permissions';
import { StorageService } from '../media/storage.service';
import { validBusinessDocuments } from './business-documents.policy';
import type { BusinessQueueDto,BusinessSubmitDto,BusinessDocumentReviewDto } from './business.dto';
@Injectable()
export class BusinessService{
 constructor(private readonly db:PrismaService,private readonly storage:StorageService){}
 private async profile(tx:Prisma.TransactionClient,id:string){
  const p=await tx.customerProfile.findFirst({where:{userId:id,user:{role:'CUSTOMER',active:true}},include:{pricingApproval:true}});
  if(!p)throw new ForbiddenException();return p;
 }
 async status(id:string){const p=await this.profile(this.db,id);return businessView(p,p.pricingApproval);}
 async submit(id:string,dto:BusinessSubmitDto){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+id},0))`;
   const p=await this.profile(tx,id);
   if(!businessComplete(p)||!p.businessName||!p.businessType)throw new ConflictException('Compléter les informations professionnelles');
   if(currentReview(p,p.pricingApproval)&&['PENDING','APPROVED'].includes(p.pricingApproval!.status))return businessView(p,p.pricingApproval);
   if(!validBusinessDocuments(dto.documents))throw new BadRequestException('Pièces obligatoires manquantes ou en double');
   const media=await tx.media.findMany({where:{id:{in:dto.documents.map(d=>d.mediaId)},ownerId:id,purpose:'KYC',status:'READY'}});
   if(media.length!==dto.documents.length)throw new BadRequestException('Justificatif non autorisé');
   const previous=p.pricingApproval?.requestId?await tx.businessDossier.findUnique({where:{id:p.pricingApproval.requestId},include:{documents:true}}):null;
   if(previous&&previous.revision===p.businessRevision&&previous.documents.some(d=>d.status==='REJECTED'&&dto.documents.some(n=>n.mediaId===d.mediaId)))throw new BadRequestException('Remplacer les pièces rejetées');
   const requestId=randomUUID();
   await tx.businessDossier.create({data:{id:requestId,customerId:id,revision:p.businessRevision,snapshot:{businessName:p.businessName,businessType:p.businessType,businessRepresentative:p.businessRepresentative,businessAddress:p.businessAddress,businessNif:p.businessNif,businessRccm:p.businessRccm},documents:{create:dto.documents.map(d=>({kind:d.kind,mediaId:d.mediaId}))}}});
   const data={businessName:p.businessName,businessType:p.businessType,revision:p.businessRevision,requestId,status:'PENDING',approved:false,submittedAt:new Date(),reviewedAt:null,reviewedBy:null,reason:null};
   const r=await tx.businessPricingApproval.upsert({where:{customerId:id},create:{customerId:id,...data},update:data});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'BUSINESS_REVIEW_SUBMITTED',details:{requestId,revision:p.businessRevision}}});
   return businessView(p,r);
  });
 }
 async history(id:string){await this.profile(this.db,id);return this.db.businessDossier.findMany({where:{customerId:id},include:{documents:true},orderBy:{createdAt:'desc'},take:100});}
 async detail(actorId:string,id:string){await this.reviewer(actorId);const d=await this.db.businessDossier.findUnique({where:{id},include:{documents:{include:{media:{select:{mime:true,size:true}}}}}});if(!d)throw new NotFoundException();return d;}
 private async reviewer(id:string,tx:Prisma.TransactionClient=this.db){const u=await tx.user.findUnique({where:{id},include:{permissions:true}});if(!u||!can(u,'pricing.approve'))throw new ForbiddenException();}
 async download(actorId:string,id:string,docId:string){await this.reviewer(actorId);const d=await this.db.businessDocument.findFirst({where:{id:docId,dossierId:id,media:{purpose:'KYC',status:'READY'}},include:{dossier:true,media:true}});if(!d||d.media.ownerId!==d.dossier.customerId)throw new NotFoundException();await this.db.accessAudit.create({data:{actorId,targetId:d.dossier.customerId,action:'BUSINESS_DOCUMENT_READ',details:{requestId:id,documentId:docId}}});return {url:await this.storage.url(d.media.bucket,d.media.key),expiresIn:60};}
 async reviewDocument(actorId:string,id:string,docId:string,dto:BusinessDocumentReviewDto){return this.db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
  await this.reviewer(actorId,tx);const d=await tx.businessDossier.findUnique({where:{id}});if(!d)throw new NotFoundException();
  const p=await this.profile(tx,d.customerId);if(p.businessRevision!==d.revision||p.pricingApproval?.requestId!==id||p.pricingApproval?.status!=='PENDING')throw new ConflictException('Dossier obsolète');
  const doc=await tx.businessDocument.findFirst({where:{id:docId,dossierId:id,media:{ownerId:d.customerId,purpose:'KYC',status:'READY'}}});if(!doc)throw new NotFoundException();
  if(dto.reason.trim().length<5)throw new BadRequestException('Motif requis');const row=await tx.businessDocument.update({where:{id:docId},data:{status:dto.decision,reason:dto.reason.trim(),reviewedBy:actorId,reviewedAt:new Date()}});
  await tx.accessAudit.create({data:{actorId,targetId:d.customerId,action:'BUSINESS_DOCUMENT_REVIEW',details:{requestId:id,documentId:docId,decision:dto.decision,reason:dto.reason.trim()}}});return row;
 });}
 async queue(q:BusinessQueueDto){
  const where:Prisma.BusinessPricingApprovalWhereInput={status:q.status,customer:{user:{role:'CUSTOMER',active:true}}};
  const [rows,total]=await this.db.$transaction([this.db.businessPricingApproval.findMany({where,include:{customer:{select:{displayName:true,businessName:true,businessType:true,businessRepresentative:true,businessAddress:true,businessNif:true,businessRccm:true,businessRevision:true,user:{select:{phone:true}}}}},orderBy:[{submittedAt:'desc'},{customerId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.businessPricingApproval.count({where})]);
  return {items:rows,total,page:q.page,limit:q.limit};
 }
}
