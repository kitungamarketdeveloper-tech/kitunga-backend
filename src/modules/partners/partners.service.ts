import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { effectiveKyc, isPartner, validReview, type PartnerRole } from './partner.policy';
import { farmerProfileComplete,pickupView,pickupSnapshot,validPickupCoordinates } from './farmer-profile.policy';
import type { FarmerProfileDto, RiderProfileDto, KycSubmitDto, KycReviewDto, PartnerQueryDto, KycQueryDto } from './partners.dto';
const publicRequest={id:true,revision:true,status:true,reviewedAt:true,payoutVerified:true,createdAt:true} satisfies Prisma.KycRequestSelect;
const profileUser={user:{select:{id:true,phone:true,active:true,role:true}}} satisfies Prisma.PartnerProfileInclude;
const farmerSelect={id:true,phone:true,active:true,role:true,createdAt:true,farmerIdentity:{select:{firstName:true,lastName:true,farmName:true}},partnerProfiles:{where:{role:'FARMER'},take:1}} satisfies Prisma.UserSelect;
type FarmerRow=Prisma.UserGetPayload<{select:typeof farmerSelect}>;
function farmerView(u:FarmerRow){
 const p=u.partnerProfiles[0];
 const identity=u.farmerIdentity;
 return {userId:u.id,role:'FARMER',firstName:p?.firstName??identity?.firstName??null,lastName:p?.lastName??identity?.lastName??null,farmName:p?.farmName??identity?.farmName??null,
 farmDescription:p?.farmDescription??null,pickupCity:p?.pickupCity??null,commune:p?.commune??null,address:p?.address??null,pickupLandmark:p?.pickupLandmark??null,pickupInstructions:p?.pickupInstructions??null,latitude:p?.latitude??null,longitude:p?.longitude??null,
 payoutPhone:p?.payoutPhone??null,payoutOperator:p?.payoutOperator??null,revision:p?.revision??null,createdAt:p?.createdAt??u.createdAt,updatedAt:p?.updatedAt??null,
 user:{id:u.id,phone:u.phone,active:u.active,role:u.role},professionalProfileCompleted:farmerProfileComplete(p),pickup:pickupView(p)};
}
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
  if(role==='FARMER'){
   const u=await tx.user.findFirst({where:{id,role:'FARMER'},select:farmerSelect});if(!u)throw new NotFoundException();
   const p=u.partnerProfiles[0];const last=p?await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision},orderBy:[{createdAt:'desc'},{id:'desc'}],select:publicRequest}):null;
   return {...farmerView(u),kyc:effectiveKyc(p?.revision??0,last)};
  }
  const p=await this.profile(tx,id,role);
  const last=await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision},orderBy:[{createdAt:'desc'},{id:'desc'}],select:publicRequest});
  return {...p,kyc:effectiveKyc(p.revision,last)};
 }
 async get(id:string,role:PartnerRole){await this.ensure(this.db,id,role);return this.view(this.db,id,role);}
 save(id:string,role:PartnerRole,dto:FarmerProfileDto|RiderProfileDto){return this.locked(async tx=>{
  await this.ensure(tx,id,role);
  if((role==='FARMER')!==('farmName' in dto))throw new BadRequestException();
  const prior=await tx.partnerProfile.findUnique({where:{userId_role:{userId:id,role}}});
  const farmer='farmName' in dto;
  if(!validPickupCoordinates(dto.latitude,dto.longitude))throw new BadRequestException('Fournir les deux coordonnées GPS ou aucune');
  if(!farmer&&(dto.latitude==null||dto.longitude==null))throw new BadRequestException('Coordonnées Rider obligatoires');
  const common={firstName:dto.firstName,lastName:dto.lastName,commune:dto.commune,address:dto.address,latitude:dto.latitude??null,longitude:dto.longitude??null};
  const data=farmer?{...common,farmName:dto.farmName,farmDescription:dto.farmDescription??null,pickupCity:dto.pickupCity,pickupLandmark:dto.pickupLandmark??null,pickupInstructions:dto.pickupInstructions??null,vehicleType:null,vehiclePlate:null}
   :{...common,farmName:null,farmDescription:null,pickupCity:null,pickupLandmark:null,pickupInstructions:null,vehicleType:dto.vehicleType,vehiclePlate:dto.vehiclePlate??null};
  // Payout details are not writable via the professional profile endpoint.
  if(prior&&Object.entries(data).every(([key,value])=>prior[key as keyof typeof data]===value))return this.view(tx,id,role);
  const updated=await tx.partnerProfile.upsert({where:{userId_role:{userId:id,role}},create:{userId:id,role,...data},update:{...data,revision:{increment:1}}});
  if(farmer){
   const identity={firstName:dto.firstName,lastName:dto.lastName,farmName:dto.farmName};
   await tx.farmerIdentity.upsert({where:{userId:id},create:{userId:id,...identity},update:identity});
   await tx.financialAuthorization.deleteMany({where:{userId:id,consumedAt:null}});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'FARMER_PROFILE_UPDATED',details:{revision:updated.revision}}});
  }
  await tx.kycRequest.updateMany({where:{userId:id,role,status:'PENDING'},data:{status:'SUPERSEDED'}});
  return this.view(tx,id,role);
 });}
 // Internal only: copy pickup fields inside the future order/mission transaction before inventory/ledger locks.
 async pickupSnapshotInTransaction(tx:Prisma.TransactionClient,id:string){
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
  await this.ensure(tx,id,'FARMER');const p=await this.profile(tx,id,'FARMER');
  if(!farmerProfileComplete(p))throw new ConflictException('Lieu de collecte incomplet');return pickupSnapshot(p);
 }
 async history(id:string,role:PartnerRole){await this.ensure(this.db,id,role);return this.db.kycRequest.findMany({where:{userId:id,role},select:publicRequest,orderBy:[{createdAt:'desc'},{id:'desc'}],take:100});}
 submit(id:string,role:PartnerRole,dto:KycSubmitDto){return this.locked(async tx=>{
  await this.ensure(tx,id,role);const p=await this.profile(tx,id,role);
  if(role==='FARMER'&&!farmerProfileComplete(p))throw new ConflictException('Compléter le profil producteur et le lieu de collecte');
  const evidence=await tx.media.findFirst({where:{id:dto.evidenceReference,ownerId:id,purpose:'KYC',status:'READY'}});
  if(!evidence)throw new BadRequestException('Pièce KYC privée introuvable');
  const existing=await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision,status:{in:['APPROVED','PENDING']}}});
  if(existing)throw new ConflictException('Dossier déjà soumis ou validé');
  const {createdAt,updatedAt,...snapshot}=p;
  return tx.kycRequest.create({data:{userId:id,role,revision:p.revision,evidenceReference:dto.evidenceReference,profileSnapshot:snapshot},select:publicRequest});
 });}
 async list(role:PartnerRole,q:PartnerQueryDto){
  if(role==='FARMER'){
   const s=q.search?{contains:q.search,mode:'insensitive' as const}:undefined;
   const where:Prisma.UserWhereInput={role:'FARMER',...(s?{OR:[{phone:{contains:q.search}},{farmerIdentity:{is:{OR:[{firstName:s},{lastName:s},{farmName:s}]}}},{partnerProfiles:{some:{role:'FARMER',OR:[{firstName:s},{lastName:s},{farmName:s},{commune:s},{pickupCity:s}]}}}]}:{})};
   const [rows,total]=await this.db.$transaction([this.db.user.findMany({where,select:farmerSelect,orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.user.count({where})]);return {items:rows.map(farmerView),total,page:q.page,limit:q.limit};
  }
  const where:Prisma.PartnerProfileWhereInput={role,user:{role},...(q.search?{OR:[{firstName:{contains:q.search,mode:'insensitive'}},{lastName:{contains:q.search,mode:'insensitive'}},{farmName:{contains:q.search,mode:'insensitive'}},{user:{phone:{contains:q.search}}}]}:{})};
  const [items,total]=await this.db.$transaction([this.db.partnerProfile.findMany({where,include:profileUser,orderBy:[{createdAt:'desc'},{userId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.partnerProfile.count({where})]);
  return {items,total,page:q.page,limit:q.limit};
 }
 async adminGet(id:string,role:PartnerRole){if(role==='FARMER')return this.view(this.db,id,role);const p=await this.db.partnerProfile.findFirst({where:{userId:id,role,user:{role}},include:profileUser});if(!p)throw new NotFoundException();return {...p,...await this.view(this.db,id,role)};}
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
  if(row.role==='FARMER'&&!farmerProfileComplete(profile))throw new ConflictException('Profil producteur incomplet');
  if(dto.payoutVerified&&(!profile.payoutPhone||!profile.payoutOperator))throw new BadRequestException('Destination Mobile Money non renseignée');
  if(!validReview(row.role,dto.decision,dto.payoutVerified))throw new BadRequestException('Décision incohérente');
  const result=await tx.kycRequest.update({where:{id},data:{status:dto.decision,reviewedBy:actorId,reviewedAt:new Date(),reviewReason:dto.reason,payoutVerified:dto.payoutVerified}});
  await tx.accessAudit.create({data:{actorId,targetId:row.userId,action:'KYC_REVIEW',details:{requestId:id,role:row.role,revision:row.revision,decision:dto.decision,payoutVerified:dto.payoutVerified}}});return result;
 });}
}
