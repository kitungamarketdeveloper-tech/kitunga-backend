import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../media/storage.service';
import { can, type Permission } from '../roles/permissions';
import { publicProductWhere,validGallery,galleryPublishable,publicationState,PRODUCT_MIMES } from './publication.policy';
import { validUnits,unitsCover,effectiveCategoryActive } from './category.policy';
import type { CategoryDto, CategoryUpdateDto, ProductDto, CatalogQuery } from './catalog.dto';
const include={prices:{where:{current:true}},category:{select:{id:true,name:true,code:true}},images:{select:{mediaId:true,position:true},orderBy:{position:'asc'}}} satisfies Prisma.ProductInclude;
const categorySelect={id:true,code:true,name:true,parentId:true,active:true,position:true,description:true,allowedUnits:true,parent:{select:{active:true}}} satisfies Prisma.CategorySelect;
type CategoryRow=Prisma.CategoryGetPayload<{select:typeof categorySelect}>;
const visible=publicProductWhere;
function productView<T extends {active:boolean;blocked:boolean;publishedAt:Date|null;images:{mediaId:string;position:number}[];id:string}>(p:T){return {...p,publicationStatus:publicationState(p),images:p.images.map(i=>({...i,imagePath:'/api/v1/catalog/products/'+p.id+'/images/'+i.mediaId}))};}
@Injectable()
export class CatalogService {
 constructor(private readonly db:PrismaService,private readonly storage:StorageService){}
 private locked<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;return fn(tx);});}
 private async farmer(tx:Prisma.TransactionClient,id:string){const u=await tx.user.findUnique({where:{id}});if(!u?.active||u.role!=='FARMER')throw new ForbiddenException();}
 private async admin(tx:Prisma.TransactionClient,id:string,p:Permission){const u=await tx.user.findUnique({where:{id},include:{permissions:true}});if(!u||!can(u,p))throw new ForbiddenException();}
 private async categoryViews(rows:CategoryRow[]){
  const images=await this.db.mediaBinding.findMany({where:{kind:'CATEGORY',targetId:{in:rows.map(r=>r.id)},active:true,media:{purpose:'CATEGORY',status:'READY'}},select:{targetId:true,mediaId:true}});
  const byId=new Map(images.map(i=>[i.targetId,i.mediaId]));
  return rows.map(({parent,...c})=>({...c,effectiveActive:effectiveCategoryActive({...c,parent}),imageMediaId:byId.get(c.id)??null,imagePath:byId.has(c.id)?'/api/v1/catalog/categories/'+c.id+'/image':null}));
 }
 async categories(all=false){const rows=await this.db.category.findMany({where:all?{}:{active:true,OR:[{parentId:null},{parent:{active:true}}]},orderBy:[{position:'asc'},{name:'asc'},{id:'asc'}],select:categorySelect});return this.categoryViews(rows);}
 async category(id:string,all=false){const row=await this.db.category.findFirst({where:{id,...(all?{}:{active:true,OR:[{parentId:null},{parent:{active:true}}]})},select:categorySelect});if(!row)throw new NotFoundException();return (await this.categoryViews([row]))[0];}
 createCategory(actor:string,dto:CategoryDto){return this.locked(async tx=>{await this.admin(tx,actor,'catalog.manage');if(!validUnits(dto.allowedUnits))throw new BadRequestException('Unités invalides');if(dto.parentId){const p=await tx.category.findUnique({where:{id:dto.parentId}});if(!p||p.parentId)throw new BadRequestException('Deux niveaux de catégories maximum');}if(await tx.category.findUnique({where:{code:dto.code}}))throw new ConflictException('Code existant');const c=await tx.category.create({data:{...dto,description:dto.description??null,position:dto.position??0}});await tx.accessAudit.create({data:{actorId:actor,targetId:c.id,action:'CATEGORY_CREATED',details:{code:c.code}}});return c;});}
 updateCategory(actor:string,id:string,dto:CategoryUpdateDto){return this.locked(async tx=>{
  await this.admin(tx,actor,'catalog.manage');const c=await tx.category.findUnique({where:{id}});if(!c)throw new NotFoundException();
  if(!validUnits(dto.allowedUnits))throw new BadRequestException('Unités invalides');
  const [products,prices]=await Promise.all([tx.product.findMany({where:{categoryId:id},distinct:['unit'],select:{unit:true}}),tx.priceVersion.findMany({where:{current:true,product:{categoryId:id}},distinct:['saleUnit'],select:{saleUnit:true}})]);
  const used=[...products.map(p=>p.unit),...prices.map(p=>p.saleUnit)];
  if(!unitsCover(dto.allowedUnits,used))throw new ConflictException('Une unité est encore utilisée par un produit ou un tarif courant');
  const data={name:dto.name,description:dto.description??null,position:dto.position,allowedUnits:dto.allowedUnits};
  const updated=await tx.category.update({where:{id},data});
  await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'CATEGORY_UPDATED',details:{before:{name:c.name,description:c.description,position:c.position,allowedUnits:c.allowedUnits},after:data}}});return updated;
 });}
 categoryStatus(actor:string,id:string,active:boolean){return this.locked(async tx=>{await this.admin(tx,actor,'catalog.manage');const c=await tx.category.findUnique({where:{id}});if(!c)throw new NotFoundException();const updated=await tx.category.update({where:{id},data:{active}});await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'CATEGORY_STATUS',details:{before:c.active,after:active}}});return updated;});}
 async list(q:CatalogQuery,mode:'public'|'farmer'|'admin',farmerId?:string){if(mode==='farmer')await this.farmer(this.db,farmerId!);const where:Prisma.ProductWhereInput={AND:[mode==='public'?visible:mode==='farmer'?{farmerId}:{},q.categoryId?{category:{OR:[{id:q.categoryId},{parentId:q.categoryId}]}}:{},q.search?{OR:[{name:{contains:q.search,mode:'insensitive'}},{origin:{contains:q.search,mode:'insensitive'}}]}:{}]};const orderBy:Prisma.ProductOrderByWithRelationInput[]=q.sort==='name'?[{name:'asc'},{id:'asc'}]:[{createdAt:'desc'},{id:'desc'}];const [items,total]=await this.db.$transaction([this.db.product.findMany({where,include,orderBy,skip:(q.page-1)*q.limit,take:q.limit}),this.db.product.count({where})]);return {items:items.map(productView),total,page:q.page,limit:q.limit};}
 async get(id:string,mode:'public'|'farmer'|'admin',farmerId?:string){if(mode==='farmer')await this.farmer(this.db,farmerId!);const p=await this.db.product.findFirst({where:{id,...(mode==='public'?visible:mode==='farmer'?{farmerId}:{})},include});if(!p)throw new NotFoundException();return productView(p);}
 save(farmerId:string,dto:ProductDto,id?:string){return this.locked(async tx=>{await this.farmer(tx,farmerId);if(!validGallery(dto.imageIds))throw new BadRequestException('Maximum de cinq images distinctes');const category=await tx.category.findFirst({where:{id:dto.categoryId,active:true,OR:[{parentId:null},{parent:{active:true}}]}});if(!category)throw new BadRequestException('Catégorie inactive ou absente');if(!category.allowedUnits.includes(dto.unit))throw new BadRequestException('Unité non autorisée dans cette catégorie');await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`media:${farmerId}`},0))`;if(await tx.media.count({where:{id:{in:dto.imageIds},ownerId:farmerId,purpose:'PRODUCT',status:'READY',mime:{in:PRODUCT_MIMES}}})!==dto.imageIds.length)throw new BadRequestException('Image non disponible ou non autorisée');const {imageIds,...data}=dto;let product;if(id){const old=await tx.product.findFirst({where:{id,farmerId}});if(!old)throw new NotFoundException();if(old.blocked)throw new ForbiddenException('Produit bloqué');if(old.categoryId!==dto.categoryId){const current=await tx.priceVersion.findMany({where:{productId:id,current:true},select:{saleUnit:true}});if(!unitsCover(category.allowedUnits,current.map(p=>p.saleUnit)))throw new ConflictException('Les tarifs courants ne sont pas compatibles avec la nouvelle catégorie');}if(old.unit!==dto.unit&&(await tx.stockMovement.count({where:{productId:id}})||await tx.priceVersion.count({where:{productId:id}})))throw new ConflictException('Unité figée après le premier mouvement de stock ou tarif');product=await tx.product.update({where:{id},data:{...data,active:false}});await tx.productImage.deleteMany({where:{productId:id}});}else{product=await tx.product.create({data:{...data,farmerId}});}if(imageIds.length)await tx.productImage.createMany({data:imageIds.map((mediaId,position)=>({productId:product.id,mediaId,position}))});await tx.accessAudit.create({data:{actorId:farmerId,targetId:farmerId,action:id?'PRODUCT_UPDATED':'PRODUCT_CREATED',details:{productId:product.id,requiresPublication:true}}});return productView(await tx.product.findUniqueOrThrow({where:{id:product.id},include}));});}
 activate(farmerId:string,id:string,active:boolean){return this.locked(async tx=>{
  await this.farmer(tx,farmerId);
  const p=await tx.product.findFirst({where:{id,farmerId},include:{category:{include:{parent:true}},images:{include:{media:true}}}});if(!p)throw new NotFoundException();
  if(active){
   if(p.blocked||!p.category.active||(p.category.parent&&!p.category.parent.active)||!p.category.allowedUnits.includes(p.unit)||!galleryPublishable(p.images,farmerId))throw new ConflictException('Produit non publiable : catégorie, unité, modération ou galerie');
   const profile=await tx.partnerProfile.findUnique({where:{userId_role:{userId:farmerId,role:'FARMER'}}});
   if(!profile?.catalogEligible||!await tx.kycRequest.findFirst({where:{userId:farmerId,role:'FARMER',revision:profile.revision,policyVersion:2,status:'APPROVED'},select:{id:true}}))throw new ConflictException('KYC producteur courant requis');
  }
  if(p.active===active)return productView(await tx.product.findUniqueOrThrow({where:{id},include}));
  const updated=await tx.product.update({where:{id},data:{active,...(active?{publishedAt:new Date()}: {})},include});
  await tx.accessAudit.create({data:{actorId:farmerId,targetId:farmerId,action:active?'PRODUCT_PUBLISHED':'PRODUCT_PAUSED',details:{productId:id}}});
  return productView(updated);
 });}
 moderate(actor:string,id:string,blocked:boolean,reason:string){return this.locked(async tx=>{await this.admin(tx,actor,'catalog.manage');const p=await tx.product.findUnique({where:{id}});if(!p)throw new NotFoundException();const updated=await tx.product.update({where:{id},data:{blocked,active:false,moderationReason:reason},include});await tx.accessAudit.create({data:{actorId:actor,targetId:p.farmerId,action:'PRODUCT_MODERATION',details:{productId:id,before:p.blocked,after:blocked,reason}}});return productView(updated);});}
 async image(productId:string,mediaId:string){const row=await this.db.productImage.findFirst({where:{productId,mediaId,product:visible,media:{status:'READY',purpose:'PRODUCT',mime:{in:PRODUCT_MIMES}}},include:{media:true}});if(!row)throw new NotFoundException();return {url:await this.storage.url(row.media.bucket,row.media.key,true),expiresIn:60};}
}
