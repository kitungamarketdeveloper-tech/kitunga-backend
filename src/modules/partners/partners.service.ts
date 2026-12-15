import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { effectiveKyc, isPartner, validReview, type PartnerRole } from './partner.policy';
import type { FarmerProfileDto, RiderProfileDto, KycSubmitDto, KycReviewDto, PartnerQueryDto, KycQueryDto } from './partners.dto';
const publicRequest={id:true,revision:true,status:true,reviewedAt:true,payoutVerified:true,createdAt:true} satisfies Prisma.KycRequestSelect;
const profileUser={user:{select:{id:true,phone:true,active:true,role:true}}} satisfies Prisma.PartnerProfileInclude;
@Injectable()
export class PartnersService {
 constructor(private readonly db:PrismaService){}
 private async ensure(tx:Prisma.TransactionClient,id:string,role:PartnerRole){
  const u=await tx.user.findUnique({where:{id},select:{role:true,active:true}});
  if(!u?.active||u.role!==role)throw new ForbiddenException();
 }
 private async locked<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
  return this.db.$transaction(async tx=>{
   // Same lock as role/status/permission mutations; prevents review against changed role or profile.
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   return fn(tx);
  });
 }
 private async profile(tx:Prisma.TransactionClient,id:string,role:PartnerRole){
  const row=await tx.partnerProfile.findUnique({where:{userId_role:{userId:id,role}}});
  if(!row)throw new NotFoundException('Profil professionnel absent');return row;
 }
 private async view(tx:Prisma.TransactionClient,id:string,role:PartnerRole){
  const p=await this.profile(tx,id,role);
  const last=await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision},orderBy:[{createdAt:'desc'},{id:'desc'}],select:publicRequest});
  return {...p,kyc:effectiveKyc(p.revision,last)};
 }
 async get(id:string,role:PartnerRole){await this.ensure(this.db,id,role);return this.view(this.db,id,role);}
 save(id:string,role:PartnerRole,dto:FarmerProfileDto|RiderProfileDto){return this.locked(async tx=>{
  await this.ensure(tx,id,role);
  const common={firstName:dto.firstName,lastName:dto.lastName,commune:dto.commune,address:dto.address,latitude:dto.latitude,longitude:dto.longitude};
  if((role==='FARMER')!==('farmName' in dto))throw new BadRequestException();
  const data={...common,farmName:'farmName' in dto?dto.farmName:null,vehicleType:'vehicleType' in dto?dto.vehicleType:null,vehiclePlate:'vehicleType' in dto?dto.vehiclePlate??null:null,payoutPhone:'farmName' in dto?dto.payoutPhone:null,payoutOperator:'farmName' in dto?dto.payoutOperator:null};
  const prior=await tx.partnerProfile.findUnique({where:{userId_role:{userId:id,role}}});
  if(prior&&Object.entries(data).every(([key,value])=>prior[key as keyof typeof data]===value))return this.view(tx,id,role);
  await tx.partnerProfile.upsert({where:{userId_role:{userId:id,role}},create:{userId:id,role,...data},update:{...data,revision:{increment:1}}});
  await tx.kycRequest.updateMany({where:{userId:id,role,status:'PENDING'},data:{status:'SUPERSEDED'}});
  return this.view(tx,id,role);
 });}
 async history(id:string,role:PartnerRole){await this.ensure(this.db,id,role);return this.db.kycRequest.findMany({where:{userId:id,role},select:publicRequest,orderBy:[{createdAt:'desc'},{id:'desc'}],take:100});}
 submit(id:string,role:PartnerRole,dto:KycSubmitDto){return this.locked(async tx=>{
  await this.ensure(tx,id,role);const p=await this.profile(tx,id,role);
  const evidence=await tx.media.findFirst({where:{id:dto.evidenceReference,ownerId:id,purpose:'KYC',status:'READY'}});
  if(!evidence)throw new BadRequestException('Pièce KYC privée introuvable');
  const existing=await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision,status:{in:['APPROVED','PENDING']}}});
  if(existing)throw new ConflictException('Dossier déjà soumis ou validé');
  const {createdAt,updatedAt,...snapshot}=p;
  return tx.kycRequest.create({data:{userId:id,role,revision:p.revision,evidenceReference:dto.evidenceReference,profileSnapshot:snapshot},select:publicRequest});
 });}
 async list(role:PartnerRole,q:PartnerQueryDto){
  const where:Prisma.PartnerProfileWhereInput={role,user:{role},...(q.search?{OR:[{firstName:{contains:q.search,mode:'insensitive'}},{lastName:{contains:q.search,mode:'insensitive'}},{farmName:{contains:q.search,mode:'insensitive'}},{user:{phone:{contains:q.search}}}]}:{})};
  const [items,total]=await this.db.$transaction([this.db.partnerProfile.findMany({where,include:profileUser,orderBy:[{createdAt:'desc'},{userId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.partnerProfile.count({where})]);
  return {items,total,page:q.page,limit:q.limit};
 }
 async adminGet(id:string,role:PartnerRole){const p=await this.db.partnerProfile.findFirst({where:{userId:id,role,user:{role}},include:profileUser});if(!p)throw new NotFoundException();return {...p,...await this.view(this.db,id,role)};}
 async kycList(q:KycQueryDto){
  const where:Prisma.KycRequestWhereInput={role:q.role,status:q.status,...(q.search?{OR:[{evidenceReference:{contains:q.search,mode:'insensitive'}},{profile:{user:{phone:{contains:q.search}}}}]}:{})};
  const [items,total]=await this.db.$transaction([this.db.kycRequest.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.kycRequest.count({where})]);return {items,total,page:q.page,limit:q.limit};
 }
 async kycGet(id:string){const row=await this.db.kycRequest.findUnique({where:{id}});if(!row)throw new NotFoundException();return row;}
 review(actorId:string,id:string,dto:KycReviewDto){return this.locked(async tx=>{
  const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});
  if(!actor||!can(actor,'kyc.review'))throw new ForbiddenException();
  const row=await tx.kycRequest.findUnique({where:{id}});if(!row)throw new NotFoundException();
  if(actorId===row.userId||!isPartner(row.role))throw new ForbiddenException();
  await this.ensure(tx,row.userId,row.role);const profile=await this.profile(tx,row.userId,row.role);
  if(row.status!=='PENDING'||row.revision!==profile.revision)throw new ConflictException('Dossier non révisable');
  if(!validReview(row.role,dto.decision,dto.payoutVerified))throw new BadRequestException('Décision incohérente');
  const result=await tx.kycRequest.update({where:{id},data:{status:dto.decision,reviewedBy:actorId,reviewedAt:new Date(),reviewReason:dto.reason,payoutVerified:dto.payoutVerified}});
  await tx.accessAudit.create({data:{actorId,targetId:row.userId,action:'KYC_REVIEW',details:{requestId:id,role:row.role,revision:row.revision,decision:dto.decision,payoutVerified:dto.payoutVerified}}});return result;
 });}
}
