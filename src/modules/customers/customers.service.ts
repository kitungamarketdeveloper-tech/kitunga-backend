import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { customerSegments, validBusinessPair } from './customer.policy';
import type { CustomerProfileDto, CustomerAddressDto, CustomerQueryDto } from './customers.dto';
const profileInclude={user:{select:{id:true,phone:true,active:true}}} satisfies Prisma.CustomerProfileInclude;
@Injectable()
export class CustomersService {
 constructor(private readonly db:PrismaService){}
 private async ensure(tx:Prisma.TransactionClient,id:string){
  const user=await tx.user.findUnique({where:{id},select:{role:true,active:true}});
  if(!user?.active||user.role!=='CUSTOMER')throw new ForbiddenException();
 }
 private async locked<T>(id:string,fn:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
  return this.db.$transaction(async tx=>{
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
 async get(id:string){await this.ensure(this.db,id);const p=await this.requireProfile(this.db,id);return {...p,segments:customerSegments(p.businessName)};}
 async save(id:string,dto:CustomerProfileDto){return this.locked(id,async tx=>{
  const name=dto.businessName??null,type=dto.businessType??null;
  if(!validBusinessPair(name,type))throw new BadRequestException('Renseigner ensemble le nom et le type de l’établissement');
  const previous=await tx.customerProfile.findUnique({where:{userId:id}});
  if(previous&&(previous.businessName!==name||previous.businessType!==type))await tx.businessPricingApproval.updateMany({where:{customerId:id},data:{approved:false}});
  const data={firstName:dto.firstName,lastName:dto.lastName,displayName:previous?.displayName??[dto.firstName,dto.lastName].join(' '),businessName:name,businessType:type};
  const p=await tx.customerProfile.upsert({where:{userId:id},create:{userId:id,...data,language:dto.language??'fr'},update:{...data,language:dto.language}});
  return {...p,segments:customerSegments(p.businessName)};
 });}
 async addresses(id:string){await this.ensure(this.db,id);await this.requireProfile(this.db,id);return this.db.customerAddress.findMany({where:{customerId:id},orderBy:[{isDefault:'desc'},{createdAt:'asc'},{id:'asc'}]});}
 async add(id:string,dto:CustomerAddressDto){return this.locked(id,async tx=>{
  await this.requireProfile(tx,id);const count=await tx.customerAddress.count({where:{customerId:id}});
  if(count>=20)throw new ConflictException('Maximum de 20 adresses');
  return tx.customerAddress.create({data:{customerId:id,...dto,isDefault:count===0}});
 });}
 async update(id:string,addressId:string,dto:CustomerAddressDto){return this.locked(id,async tx=>{
  await this.address(tx,id,addressId);return tx.customerAddress.update({where:{id:addressId},data:{...dto,landmark:dto.landmark??null}});
 });}
 async setDefault(id:string,addressId:string){return this.locked(id,async tx=>{
  await this.address(tx,id,addressId);await tx.customerAddress.updateMany({where:{customerId:id,isDefault:true},data:{isDefault:false}});
  return tx.customerAddress.update({where:{id:addressId},data:{isDefault:true}});
 });}
 async remove(id:string,addressId:string){return this.locked(id,async tx=>{
  const row=await this.address(tx,id,addressId);await tx.customerAddress.delete({where:{id:addressId}});
  if(row.isDefault){const next=await tx.customerAddress.findFirst({where:{customerId:id},orderBy:[{createdAt:'asc'},{id:'asc'}]});if(next)await tx.customerAddress.update({where:{id:next.id},data:{isDefault:true}});}
 });}
 async list(q:CustomerQueryDto){
  const where:Prisma.CustomerProfileWhereInput={user:{role:'CUSTOMER'},...(q.segment==='B2B'?{businessName:{not:null}}:q.segment==='B2C'?{businessName:null}:{}),...(q.search?{OR:[{displayName:{contains:q.search,mode:'insensitive'}},{firstName:{contains:q.search,mode:'insensitive'}},{lastName:{contains:q.search,mode:'insensitive'}},{businessName:{contains:q.search,mode:'insensitive'}},{user:{phone:{contains:q.search}}}]}:{})};
  const [items,total]=await this.db.$transaction([this.db.customerProfile.findMany({where,include:profileInclude,orderBy:[{createdAt:'desc'},{userId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.customerProfile.count({where})]);return {items,total,page:q.page,limit:q.limit};
 }
 async adminGet(id:string){const p=await this.db.customerProfile.findFirst({where:{userId:id,user:{role:'CUSTOMER'}},include:{...profileInclude,addresses:{orderBy:[{isDefault:'desc'},{createdAt:'asc'}]}}});if(!p)throw new NotFoundException();return p;}
}
