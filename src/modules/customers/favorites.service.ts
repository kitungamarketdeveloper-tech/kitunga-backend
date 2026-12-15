import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { publicProductWhere } from '../catalog/publication.policy';
import { eligibleB2B } from './business.policy';
import { favoriteAvailability,favoriteDisplayPrice,favoriteOffers,MAX_FAVORITES } from './favorites.policy';
import type { FavoritesQuery } from './favorites.dto';
type Identity=AuthRequest['identity'];
const productSelect={id:true,name:true,categoryId:true,category:{select:{id:true,name:true,code:true,allowedUnits:true}},origin:true,unit:true,images:{select:{mediaId:true,position:true},orderBy:{position:'asc'}},inventory:{select:{physical:true,reserved:true}},prices:{where:{current:true},orderBy:[{saleUnit:'asc'},{stockPerSale:'asc'},{id:'asc'}]}} satisfies Prisma.ProductSelect;
@Injectable()
export class FavoritesService {
 constructor(private readonly db:PrismaService){}
 private async principal(tx:Prisma.TransactionClient,i:Identity){
  if(i.role!=='CUSTOMER')throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},select:{userId:true,revokedAt:true,expiresAt:true,user:{select:{active:true,role:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!=='CUSTOMER')throw new UnauthorizedException();
  const p=await tx.customerProfile.findUnique({where:{userId:i.userId},include:{pricingApproval:true}});
  if(!p)throw new NotFoundException('Profil acheteur absent');return p;
 }
 private async mutate<T>(i:Identity,fn:(tx:Prisma.TransactionClient)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+i.userId},0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   await this.principal(tx,i);return fn(tx);
  });
 }
 add(i:Identity,productId:string){return this.mutate(i,async tx=>{
  const key={customerId:i.userId,productId};
  const previous=await tx.customerFavorite.findUnique({where:{customerId_productId:key}});
  if(previous)return {productId,favorite:true,createdAt:previous.createdAt};
  if(!await tx.product.findFirst({where:{id:productId,...publicProductWhere},select:{id:true}}))throw new NotFoundException('Produit indisponible');
  if(await tx.customerFavorite.count({where:{customerId:i.userId}})>=MAX_FAVORITES)throw new ConflictException('Maximum de 500 favoris');
  const saved=await tx.customerFavorite.create({data:key});return {productId,favorite:true,createdAt:saved.createdAt};
 });}
 remove(i:Identity,productId:string){return this.mutate(i,async tx=>{
  await tx.customerFavorite.deleteMany({where:{customerId:i.userId,productId}});
 });}
 async status(i:Identity,ids:readonly string[]){
  if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw new BadRequestException('Liste de produits invalide');
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i);
   const rows=await tx.customerFavorite.findMany({where:{customerId:i.userId,productId:{in:[...ids]}},select:{productId:true}});
   const set=new Set(rows.map(r=>r.productId));return {items:ids.map(productId=>({productId,favorite:set.has(productId)}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async list(i:Identity,q:FavoritesQuery){
  return this.db.$transaction(async tx=>{
   const customer=await this.principal(tx,i),eligible=q.segment==='B2C'||!!eligibleB2B(customer,customer.pricingApproval);
   const where={customerId:i.userId};
   const [rows,total]=await Promise.all([tx.customerFavorite.findMany({where,orderBy:[{createdAt:'desc'},{productId:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.customerFavorite.count({where})]);
   const products=await tx.product.findMany({where:{id:{in:rows.map(r=>r.productId)},...publicProductWhere},select:productSelect});
   const byId=new Map(products.map(p=>[p.id,p]));
   const items=rows.map(r=>{
    const p=byId.get(r.productId);
    // Never reveal current details of an unpublished, blocked or noncompliant product.
    if(!p)return {productId:r.productId,favorite:true,createdAt:r.createdAt,status:'UNAVAILABLE',purchasable:false,segmentEligible:eligible,product:null};
    const available=(p.inventory?.physical??0)-(p.inventory?.reserved??0);
    const offers=favoriteOffers(p.prices,p.unit,p.category.allowedUnits,available,q.segment,q.currency);
    const availability=favoriteAvailability(offers,eligible);
    const {allowedUnits,...category}=p.category;
    return {productId:r.productId,favorite:true,createdAt:r.createdAt,...availability,product:{id:p.id,name:p.name,categoryId:p.categoryId,category,origin:p.origin,unit:p.unit,available,displayPrice:favoriteDisplayPrice(offers),prices:offers,images:p.images.map(m=>({...m,imagePath:'/api/v1/catalog/products/'+p.id+'/images/'+m.mediaId}))}};
   });
   return {items,total,page:q.page,limit:q.limit,segment:q.segment,currency:q.currency,segmentEligible:eligible};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
