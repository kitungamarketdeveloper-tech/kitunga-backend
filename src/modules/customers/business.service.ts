import { ConflictException,ForbiddenException,Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { businessComplete,businessView,currentReview } from './business.policy';
import type { BusinessQueueDto } from './business.dto';
@Injectable()
export class BusinessService{
 constructor(private readonly db:PrismaService){}
 private async profile(tx:Prisma.TransactionClient,id:string){
  const p=await tx.customerProfile.findFirst({where:{userId:id,user:{role:'CUSTOMER',active:true}},include:{pricingApproval:true}});
  if(!p)throw new ForbiddenException();return p;
 }
 async status(id:string){const p=await this.profile(this.db,id);return businessView(p,p.pricingApproval);}
 async submit(id:string){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+id},0))`;
   const p=await this.profile(tx,id);
   if(!businessComplete(p)||!p.businessName||!p.businessType)throw new ConflictException('Compléter les informations professionnelles');
   if(currentReview(p,p.pricingApproval)&&['PENDING','APPROVED'].includes(p.pricingApproval!.status))return businessView(p,p.pricingApproval);
   const requestId=randomUUID();
   const data={businessName:p.businessName,businessType:p.businessType,revision:p.businessRevision,requestId,status:'PENDING',approved:false,submittedAt:new Date(),reviewedAt:null,reviewedBy:null,reason:null};
   const r=await tx.businessPricingApproval.upsert({where:{customerId:id},create:{customerId:id,...data},update:data});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'BUSINESS_REVIEW_SUBMITTED',details:{requestId,revision:p.businessRevision}}});
   return businessView(p,r);
  });
 }
 async queue(q:BusinessQueueDto){
  const where:Prisma.BusinessPricingApprovalWhereInput={status:q.status,customer:{user:{role:'CUSTOMER',active:true}}};
  const [rows,total]=await this.db.$transaction([this.db.businessPricingApproval.findMany({where,include:{customer:{select:{displayName:true,businessName:true,businessType:true,businessRepresentative:true,businessAddress:true,businessNif:true,businessRccm:true,businessRevision:true,user:{select:{phone:true}}}}},orderBy:[{submittedAt:'desc'},{customerId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.businessPricingApproval.count({where})]);
  return {items:rows,total,page:q.page,limit:q.limit};
 }
}
