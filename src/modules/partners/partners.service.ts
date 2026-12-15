import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { effectiveKyc, isPartner, type PartnerRole } from './partner.policy';
import { farmerProfileComplete,pickupView,pickupSnapshot,validPickupCoordinates } from './farmer-profile.policy';
import { riderProfileComplete,operationView } from './rider-operation.policy';
import { KYC_POLICY_VERSION,requirements,validateDocuments,validDocumentMime,documentsApproved,validReplacement } from './kyc-document.policy';
import type { FarmerProfileDto, RiderProfileDto, KycSubmitDto, KycReviewDto,KycDocumentReviewDto, PartnerQueryDto, KycQueryDto } from './partners.dto';
const publicRequest={id:true,revision:true,status:true,reviewedAt:true,reviewReason:true,payoutVerified:true,createdAt:true,policyVersion:true,previousRequestId:true,documents:{select:{id:true,kind:true,mediaId:true,required:true,status:true,reason:true,reviewedAt:true},orderBy:{kind:'asc'}}} satisfies Prisma.KycRequestSelect;
const riderSelect={id:true,phone:true,active:true,role:true,createdAt:true,riderIdentity:{select:{firstName:true,lastName:true,employeeCode:true,activatedAt:true}},riderOperation:{select:{zone:true,available:true,currentMissionId:true,locationObservedAt:true,locationReceivedAt:true}},partnerProfiles:{where:{role:'RIDER'},take:1}} satisfies Prisma.UserSelect;
type RiderRow=Prisma.UserGetPayload<{select:typeof riderSelect}>;
function riderView(u:RiderRow){const p=u.partnerProfiles[0],i=u.riderIdentity;return {userId:u.id,role:'RIDER',firstName:i?.firstName??p?.firstName??null,lastName:i?.lastName??p?.lastName??null,employeeCode:i?.employeeCode??null,activatedAt:i?.activatedAt??null,commune:p?.commune??null,address:p?.address??null,latitude:p?.latitude??null,longitude:p?.longitude??null,vehicleType:p?.vehicleType??null,vehiclePlate:p?.vehiclePlate??null,revision:p?.revision??null,createdAt:p?.createdAt??u.createdAt,updatedAt:p?.updatedAt??null,user:{id:u.id,phone:u.phone,role:u.role,active:u.active},professionalProfileCompleted:!!p&&riderProfileComplete(p)&&!!i&&p.firstName===i.firstName&&p.lastName===i.lastName,operation:operationView(u.riderOperation,new Date())};}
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
  const u=await tx.user.findFirst({where:{id,role:'RIDER'},select:riderSelect});if(!u)throw new NotFoundException();
  const p=u.partnerProfiles[0],last=p?await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision},orderBy:[{createdAt:'desc'},{id:'desc'}],select:publicRequest}):null;
  return {...riderView(u),kyc:effectiveKyc(p?.revision??0,last)};
 }
 async get(id:string,role:PartnerRole){await this.ensure(this.db,id,role);return this.view(this.db,id,role);}
 save(id:string,role:PartnerRole,dto:FarmerProfileDto|RiderProfileDto){return this.locked(async tx=>{
  await this.ensure(tx,id,role);
  if((role==='FARMER')!==('farmName' in dto))throw new BadRequestException();
  const prior=await tx.partnerProfile.findUnique({where:{userId_role:{userId:id,role}}});
  const farmer='farmName' in dto;
  if(!farmer){const i=await tx.riderIdentity.findUnique({where:{userId:id}});if(!i?.activatedAt)throw new ForbiddenException('Compte Rider non activé');if(dto.firstName!==i.firstName||dto.lastName!==i.lastName)throw new BadRequestException('Identité Rider gérée par Kitunga');const op=await tx.riderOperation.findUnique({where:{userId:id}});if(op?.currentMissionId)throw new ConflictException('Profil non modifiable pendant une mission');}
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
   await tx.payoutChallenge.deleteMany({where:{userId:id}});
   await tx.payoutDestination.updateMany({where:{userId:id,status:{in:['PENDING','VERIFIED']}},data:{status:'REVOKED',reason:'Profil producteur modifié'}});
   await tx.financialAuthorization.deleteMany({where:{userId:id,consumedAt:null}});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'FARMER_PROFILE_UPDATED',details:{revision:updated.revision}}});
  }
  if(!farmer){
   await tx.riderOperation.updateMany({where:{userId:id},data:{available:false,availabilityChangedAt:new Date(),lastLatitude:null,lastLongitude:null,lastAccuracy:null,locationObservedAt:null,locationReceivedAt:null}});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'RIDER_PROFILE_UPDATED',details:{revision:updated.revision}}});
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
 async kycRequirements(id:string,role:PartnerRole){await this.ensure(this.db,id,role);const p=await this.db.partnerProfile.findUnique({where:{userId_role:{userId:id,role}}});return requirements(role,p?.vehicleType);}
 async ownKyc(id:string,role:PartnerRole,requestId:string){await this.ensure(this.db,id,role);const row=await this.db.kycRequest.findFirst({where:{id:requestId,userId:id,role},select:publicRequest});if(!row)throw new NotFoundException();return row;}
 async history(id:string,role:PartnerRole){await this.ensure(this.db,id,role);return this.db.kycRequest.findMany({where:{userId:id,role},select:publicRequest,orderBy:[{createdAt:'desc'},{id:'desc'}],take:100});}
 submit(id:string,role:PartnerRole,dto:KycSubmitDto){return this.locked(async tx=>{
  await this.ensure(tx,id,role);const p=await this.profile(tx,id,role);
  if(role==='FARMER'&&!farmerProfileComplete(p))throw new ConflictException('Compléter le profil producteur et le lieu de collecte');
  if(role==='RIDER'){const i=await tx.riderIdentity.findUnique({where:{userId:id}});if(!i?.activatedAt||!riderProfileComplete(p)||p.firstName!==i.firstName||p.lastName!==i.lastName)throw new ConflictException('Compléter le profil Rider');}
  let rule;try{rule=validateDocuments(role,p.vehicleType,dto.documents);}catch(e){throw new BadRequestException(e instanceof Error?e.message:'Pièces invalides');}
  const media=await tx.media.findMany({where:{id:{in:dto.documents.map(d=>d.mediaId)},ownerId:id,purpose:'KYC',status:'READY'}});
  if(media.length!==dto.documents.length||dto.documents.some(d=>!validDocumentMime(d.kind,media.find(m=>m.id===d.mediaId)?.mime??'')))throw new BadRequestException('Pièce KYC privée introuvable ou format incompatible');
  const existing=await tx.kycRequest.findFirst({where:{userId:id,role,revision:p.revision,status:{in:['APPROVED','PENDING']}}});
  if(existing)throw new ConflictException('Dossier déjà soumis ou validé');
  const previous=await tx.kycRequest.findFirst({where:{userId:id,role},include:{documents:true},orderBy:[{createdAt:'desc'},{id:'desc'}]});
  if(previous&&previous.revision===p.revision&&['CHANGES_REQUESTED','REJECTED'].includes(previous.status)&&!validReplacement(previous.documents,dto.documents))throw new BadRequestException('Remplacer les pièces rejetées');
  const {createdAt,updatedAt,payoutPhone,payoutOperator,...snapshot}=p;
  const request=await tx.kycRequest.create({data:{userId:id,role,revision:p.revision,evidenceReference:dto.documents[0].mediaId,policyVersion:KYC_POLICY_VERSION,previousRequestId:previous?.id??null,profileSnapshot:snapshot,documents:{create:dto.documents.map(d=>({kind:d.kind,mediaId:d.mediaId,required:rule.required.includes(d.kind)}))}},select:publicRequest});
  await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'KYC_SUBMITTED',details:{requestId:request.id,revision:p.revision,policyVersion:KYC_POLICY_VERSION}}});return request;
 });}
 async list(role:PartnerRole,q:PartnerQueryDto){
  if(role==='FARMER'){
   const s=q.search?{contains:q.search,mode:'insensitive' as const}:undefined;
   const where:Prisma.UserWhereInput={role:'FARMER',...(s?{OR:[{phone:{contains:q.search}},{farmerIdentity:{is:{OR:[{firstName:s},{lastName:s},{farmName:s}]}}},{partnerProfiles:{some:{role:'FARMER',OR:[{firstName:s},{lastName:s},{farmName:s},{commune:s},{pickupCity:s}]}}}]}:{})};
   const [rows,total]=await this.db.$transaction([this.db.user.findMany({where,select:farmerSelect,orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.user.count({where})]);return {items:rows.map(farmerView),total,page:q.page,limit:q.limit};
  }
  const s=q.search?{contains:q.search,mode:'insensitive' as const}:undefined;
  const where:Prisma.UserWhereInput={role:'RIDER',...(s?{OR:[{phone:{contains:q.search}},{riderIdentity:{is:{OR:[{firstName:s},{lastName:s},{employeeCode:s}]}}},{riderOperation:{is:{zone:s}}},{partnerProfiles:{some:{role:'RIDER',OR:[{firstName:s},{lastName:s},{commune:s},{vehiclePlate:s}]}}}]}:{})};
  const [rows,total]=await this.db.$transaction([this.db.user.findMany({where,select:riderSelect,orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.user.count({where})]);
  return {items:rows.map(riderView),total,page:q.page,limit:q.limit};
 }
 async adminGet(id:string,role:PartnerRole){return this.view(this.db,id,role);}
 async kycList(q:KycQueryDto){
  const where:Prisma.KycRequestWhereInput={role:q.role,status:q.status,...(q.search?{OR:[{evidenceReference:{contains:q.search,mode:'insensitive'}},{profile:{user:{phone:{contains:q.search}}}}]}:{})};
  const [items,total]=await this.db.$transaction([this.db.kycRequest.findMany({where,include:{documents:{select:{id:true,kind:true,status:true,required:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.kycRequest.count({where})]);return {items,total,page:q.page,limit:q.limit};
 }
 async kycGet(id:string){const row=await this.db.kycRequest.findUnique({where:{id},include:{documents:{include:{media:{select:{mime:true,size:true}}},orderBy:{kind:'asc'}}}});if(!row)throw new NotFoundException();return row;}
 reviewDocument(actorId:string,id:string,documentId:string,dto:KycDocumentReviewDto){return this.locked(async tx=>{
  const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});if(!actor||!can(actor,'kyc.review'))throw new ForbiddenException();
  const row=await tx.kycRequest.findUnique({where:{id}});if(!row||!isPartner(row.role)||row.userId===actorId)throw new NotFoundException();
  await this.ensure(tx,row.userId,row.role);const p=await this.profile(tx,row.userId,row.role);
  if(row.status!=='PENDING'||row.revision!==p.revision||row.policyVersion!==KYC_POLICY_VERSION)throw new ConflictException('Dossier non révisable');
  const doc=await tx.kycDocument.findFirst({where:{id:documentId,requestId:id,media:{ownerId:row.userId,purpose:'KYC',status:'READY'}}});if(!doc)throw new NotFoundException();
  const updated=await tx.kycDocument.update({where:{id:doc.id},data:{status:dto.decision,reviewedBy:actorId,reviewedAt:new Date(),reason:dto.reason}});
  await tx.accessAudit.create({data:{actorId,targetId:row.userId,action:'KYC_DOCUMENT_REVIEW',details:{requestId:id,documentId,kind:doc.kind,decision:dto.decision,reason:dto.reason}}});return updated;
 });}
 review(actorId:string,id:string,dto:KycReviewDto){return this.locked(async tx=>{
  const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});
  if(!actor||!can(actor,'kyc.review'))throw new ForbiddenException();
  const row=await tx.kycRequest.findUnique({where:{id}});if(!row)throw new NotFoundException();
  if(actorId===row.userId||!isPartner(row.role))throw new ForbiddenException();
  await this.ensure(tx,row.userId,row.role);const profile=await this.profile(tx,row.userId,row.role);
  if(row.status!=='PENDING'||row.revision!==profile.revision||row.policyVersion!==KYC_POLICY_VERSION)throw new ConflictException('Dossier non révisable');
  if(row.role==='FARMER'&&!farmerProfileComplete(profile))throw new ConflictException('Profil producteur incomplet');
  if(row.role==='RIDER'){const i=await tx.riderIdentity.findUnique({where:{userId:row.userId}});if(!i?.activatedAt||!riderProfileComplete(profile)||profile.firstName!==i.firstName||profile.lastName!==i.lastName)throw new ConflictException('Profil Rider incomplet');}
  if(dto.decision==='APPROVED'){
   const docs=await tx.kycDocument.findMany({where:{requestId:id,media:{ownerId:row.userId,purpose:'KYC',status:'READY'}}});
   const count=await tx.kycDocument.count({where:{requestId:id}});
   if(docs.length!==count||!documentsApproved(requirements(row.role,profile.vehicleType).required,docs))throw new ConflictException('Toutes les pièces doivent être approuvées');
  }
  const result=await tx.kycRequest.update({where:{id},data:{status:dto.decision,reviewedBy:actorId,reviewedAt:new Date(),reviewReason:dto.reason,payoutVerified:false},select:publicRequest});
  await tx.accessAudit.create({data:{actorId,targetId:row.userId,action:'KYC_REVIEW',details:{requestId:id,role:row.role,revision:row.revision,decision:dto.decision,reason:dto.reason}}});return result;
 });}
}
