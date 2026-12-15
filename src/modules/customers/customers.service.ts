import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { customerSegments, validBusinessPair,mergeProfile,validCoordinatePair,addressView,deliverySnapshot,addressComplete } from './customer.policy';
import { mergeBusiness,businessChanged,businessView } from './business.policy';
import type { CustomerProfileDto, CustomerAddressDto, CustomerQueryDto } from './customers.dto';
const profileInclude={user:{select:{id:true,phone:true,active:true}},pricingApproval:true} satisfies Prisma.CustomerProfileInclude;
type CustomerWithApproval=Prisma.CustomerProfileGetPayload<{include:typeof profileInclude}>;
function customerView<T extends CustomerWithApproval>(row:T){const {pricingApproval,...safe}=row;return {...safe,segments:customerSegments(row.businessName),business:businessView(row,pricingApproval)};}
@Injectable()
export class CustomersService {
 constructor(private readonly db:PrismaService){}
 private async ensure(tx:Prisma.TransactionClient,id:string){
  const user=await tx.user.findUnique({where:{id},select:{role:true,active:true}});
  if(!user?.active||user.role!=='CUSTOMER')throw new ForbiddenException();
 }
 private async locked<T>(id:string,fn:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+id},0))`;
   await this.ensure(tx,id);return fn(tx);
  });
 }
 private async requireProfile(tx:Prisma.TransactionClient,id:string){
  const profile=await tx.customerProfile.findUnique({where:{userId:id}});if(!profile)throw new NotFoundException('Profil acheteur absent');return profile;
 }
 private async address(tx:Prisma.TransactionClient,id:string,addressId:string){
  const row=await tx.customerAddress.findFirst({where:{id:addressId,customerId:id}});if(!row)throw new NotFoundException('Adresse introuvable');return row;
 }
 async get(id:string){await this.ensure(this.db,id);const p=await this.db.customerProfile.findUnique({where:{userId:id},include:profileInclude});if(!p)throw new NotFoundException('Profil acheteur absent');return customerView(p);}
 async save(id:string,dto:CustomerProfileDto){return this.locked(id,async tx=>{

  const previous=await tx.customerProfile.findUnique({where:{userId:id}});
  const data=mergeProfile(dto,previous);
  if(!data.displayName?.trim())throw new BadRequestException('Nom affiché requis');
  if(!validBusinessPair(data.businessName,data.businessType))throw new BadRequestException('Renseigner ensemble le nom et le type de l’établissement');
  let organization;try{organization=mergeBusiness(data.businessName,data.businessType,dto,previous);}catch{throw new BadRequestException('Déclarer un établissement avant ses informations professionnelles');}
  const changed=!!previous&&businessChanged(previous,organization);
  if(changed){
   await tx.businessPricingApproval.updateMany({where:{customerId:id},data:{approved:false,status:'REVOKED',reason:'Informations professionnelles modifiées'}});
   await tx.accessAudit.create({data:{actorId:id,targetId:id,action:'BUSINESS_PROFILE_CHANGED',details:{revision:previous!.businessRevision+1}}});
  }
  const values={...data,...organization,businessRevision:(previous?.businessRevision??1)+(changed?1:0)};
  const p=await tx.customerProfile.upsert({where:{userId:id},create:{userId:id,...values},update:values,include:profileInclude});
  return customerView(p);
 });}
 async addresses(id:string){await this.ensure(this.db,id);await this.requireProfile(this.db,id);const rows=await this.db.customerAddress.findMany({where:{customerId:id},orderBy:[{isDefault:'desc'},{createdAt:'asc'},{id:'asc'}]});return rows.map(addressView);}
 async getAddress(id:string,addressId:string){await this.ensure(this.db,id);return addressView(await this.address(this.db,id,addressId));}
 private addressData(dto:CustomerAddressDto){if(!validCoordinatePair(dto.latitude,dto.longitude))throw new BadRequestException('Fournir les deux coordonnées GPS ou aucune');return {label:dto.label,city:dto.city,commune:dto.commune,neighborhood:dto.neighborhood,street:dto.street,parcelNumber:dto.parcelNumber,recipientName:dto.recipientName,recipientPhone:dto.recipientPhone,instructions:dto.instructions??null,landmark:dto.landmark??null,latitude:dto.latitude??null,longitude:dto.longitude??null};}
 // Internal checkout helper: caller must hold the global admin lock before customer lock and persist returned scalars in the order transaction.
 async snapshotInTransaction(tx:Prisma.TransactionClient,id:string,addressId:string){
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+id},0))`;
  await this.ensure(tx,id);const row=await this.address(tx,id,addressId);
  if(!addressComplete(row))throw new ConflictException('Compléter l’adresse de livraison');return deliverySnapshot(row);
 }
 async add(id:string,dto:CustomerAddressDto){return this.locked(id,async tx=>{
  await this.requireProfile(tx,id);const count=await tx.customerAddress.count({where:{customerId:id}});
  if(count>=20)throw new ConflictException('Maximum de 20 adresses');
  return addressView(await tx.customerAddress.create({data:{customerId:id,...this.addressData(dto),isDefault:count===0}}));
 });}
 async update(id:string,addressId:string,dto:CustomerAddressDto){return this.locked(id,async tx=>{
  await this.address(tx,id,addressId);return addressView(await tx.customerAddress.update({where:{id:addressId},data:this.addressData(dto)}));
 });}
 async setDefault(id:string,addressId:string){return this.locked(id,async tx=>{
  await this.address(tx,id,addressId);await tx.customerAddress.updateMany({where:{customerId:id,isDefault:true},data:{isDefault:false}});
  return addressView(await tx.customerAddress.update({where:{id:addressId},data:{isDefault:true}}));
 });}
 async remove(id:string,addressId:string){return this.locked(id,async tx=>{
  const row=await this.address(tx,id,addressId);await tx.customerAddress.delete({where:{id:addressId}});
  if(row.isDefault){const next=await tx.customerAddress.findFirst({where:{customerId:id},orderBy:[{createdAt:'asc'},{id:'asc'}]});if(next)await tx.customerAddress.update({where:{id:next.id},data:{isDefault:true}});}
 });}
 async list(q:CustomerQueryDto){
  const where:Prisma.CustomerProfileWhereInput={user:{role:'CUSTOMER'},...(q.segment==='B2B'?{businessName:{not:null}}:q.segment==='B2C'?{businessName:null}:{}),...(q.search?{OR:[{displayName:{contains:q.search,mode:'insensitive'}},{email:{contains:q.search,mode:'insensitive'}},{firstName:{contains:q.search,mode:'insensitive'}},{lastName:{contains:q.search,mode:'insensitive'}},{businessName:{contains:q.search,mode:'insensitive'}},{user:{phone:{contains:q.search}}}]}:{})};
  const [items,total]=await this.db.$transaction([this.db.customerProfile.findMany({where,include:profileInclude,orderBy:[{createdAt:'desc'},{userId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.customerProfile.count({where})]);return {items:items.map(customerView),total,page:q.page,limit:q.limit};
 }
 async adminGet(id:string){const p=await this.db.customerProfile.findFirst({where:{userId:id,user:{role:'CUSTOMER'}},include:{...profileInclude,addresses:{orderBy:[{isDefault:'desc'},{createdAt:'asc'}]}}});if(!p)throw new NotFoundException();return {...customerView(p),addresses:p.addresses.map(addressView)};}
}
