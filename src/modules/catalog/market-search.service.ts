import { BadRequestException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { publicProductWhere } from './publication.policy';
import { offerAvailability,readTiers } from '../pricing/pricing.policy';
import { containsPattern,searchTerms,validPriceRange } from './market-query.policy';
import type { MarketQuery } from './market-query.dto';
type Row={id:string;offerIds:string[];available:number;displayPrice:bigint;purchasable:boolean;total:bigint};
const productInclude={category:{select:{id:true,code:true,name:true}},images:{select:{mediaId:true,position:true},orderBy:{position:'asc' as const}},prices:{where:{current:true},orderBy:[{saleUnit:'asc' as const},{stockPerSale:'asc' as const}]}} satisfies Prisma.ProductInclude;
@Injectable()
export class MarketSearchService{
 constructor(private readonly db:PrismaService){}
 private query(q:MarketQuery,featured=false){
  if(!validPriceRange(q.minPrice,q.maxPrice))throw new BadRequestException('Intervalle de prix invalide');
  const terms=searchTerms(q.search);
  const nameMatch=(term:string)=>Prisma.sql`market_normalize(p."name") LIKE market_normalize(${containsPattern(term)})`;
  const termFilter=terms.map(t=>Prisma.sql`(${nameMatch(t)} OR market_normalize(p."origin") LIKE market_normalize(${containsPattern(t)}) OR market_normalize(p."description") LIKE market_normalize(${containsPattern(t)}) OR market_normalize(c."name") LIKE market_normalize(${containsPattern(t)}) OR market_normalize(COALESCE(parent."name",'')) LIKE market_normalize(${containsPattern(t)}))`);
  const rank=terms.length?Prisma.sql`(CASE WHEN market_normalize(p."name")=market_normalize(${q.search!.trim()}) THEN 100 ELSE 0 END)+${Prisma.join(terms.map(t=>Prisma.sql`CASE WHEN ${nameMatch(t)} THEN 10 ELSE 1 END`),' + ')}`:Prisma.sql`0`;
  const filters=[
   Prisma.sql`p."active" AND NOT p."blocked" AND p."publishedAt" IS NOT NULL`,
   Prisma.sql`u."active" AND u."role"='FARMER' AND pp."catalogEligible"`,
   Prisma.sql`c."active" AND (c."parentId" IS NULL OR parent."active")`,
   Prisma.sql`EXISTS (SELECT 1 FROM "product_images" pi JOIN "media" m ON m."id"=pi."mediaId" WHERE pi."productId"=p."id" AND m."status"='READY' AND m."purpose"='PRODUCT' AND m."mime" IN ('image/jpeg','image/png','image/webp'))`,
   Prisma.sql`v."current" AND v."segment"=${q.segment} AND v."currency"=${q.currency} AND v."stockUnit"=p."unit" AND p."unit"=ANY(c."allowedUnits") AND v."saleUnit"=ANY(c."allowedUnits") AND (v."stockUnit"<>v."saleUnit" OR v."stockPerSale"=1)`,
   ...termFilter
  ];
  if(q.categoryId)filters.push(Prisma.sql`(c."id"=${q.categoryId} OR c."parentId"=${q.categoryId})`);
  if(q.origin)filters.push(Prisma.sql`market_normalize(p."origin") LIKE market_normalize(${containsPattern(q.origin)})`);
  if(q.saleUnit)filters.push(Prisma.sql`v."saleUnit"=${q.saleUnit}`);
  if(q.minPrice!==undefined)filters.push(Prisma.sql`(v."tiers"->0->>'unitAmount')::bigint >= ${BigInt(q.minPrice)}`);
  if(q.maxPrice!==undefined)filters.push(Prisma.sql`(v."tiers"->0->>'unitAmount')::bigint <= ${BigInt(q.maxPrice)}`);
  if(featured)filters.push(Prisma.sql`p."featuredRank" IS NOT NULL`);
  const availability=q.availability==='IN_STOCK'?Prisma.sql`WHERE purchasable`:q.availability==='OUT_OF_STOCK'?Prisma.sql`WHERE NOT purchasable`:Prisma.empty;
  const order=featured?Prisma.sql`"featuredRank" ASC, "publishedAt" DESC, id ASC`:q.sort==='price_asc'?Prisma.sql`"displayPrice" ASC,id ASC`:q.sort==='price_desc'?Prisma.sql`"displayPrice" DESC,id ASC`:q.sort==='name'?Prisma.sql`normalized ASC,id ASC`:q.sort==='newest'?Prisma.sql`"publishedAt" DESC,id ASC`:Prisma.sql`relevance DESC,"publishedAt" DESC,id ASC`;
  const cte=Prisma.sql`WITH matching AS (
   SELECT p."id",p."publishedAt",p."featuredRank",market_normalize(p."name") AS normalized, ${rank} AS relevance,
    v."id" AS offer_id, (v."tiers"->0->>'unitAmount')::bigint AS amount,
    COALESCE(i."physical"-i."reserved",0) AS available,
    COALESCE(i."physical"-i."reserved",0)::bigint >= (v."tiers"->0->>'minQuantity')::bigint*v."stockPerSale" AS can_buy
   FROM "products" p JOIN "users" u ON u."id"=p."farmerId"
   JOIN "partner_profiles" pp ON pp."userId"=u."id" AND pp."role"='FARMER'
   JOIN "categories" c ON c."id"=p."categoryId" LEFT JOIN "categories" parent ON parent."id"=c."parentId"
   JOIN "price_versions" v ON v."productId"=p."id" LEFT JOIN "inventory" i ON i."productId"=p."id"
   WHERE ${Prisma.join(filters,' AND ')}
  ), grouped AS (
   SELECT id,"publishedAt","featuredRank",normalized,relevance,available,
    COALESCE(min(amount) FILTER (WHERE can_buy),min(amount)) AS "displayPrice",
    bool_or(can_buy) AS purchasable, array_agg(offer_id ORDER BY offer_id) AS "offerIds"
   FROM matching GROUP BY id,"publishedAt","featuredRank",normalized,relevance,available
  ), filtered AS (SELECT * FROM grouped ${availability})`;
  return {cte,order};
 }
 async list(q:MarketQuery,featured=false){
  const {cte,order}=this.query(q,featured);
  return this.db.$transaction(async tx=>{
   const rows=await tx.$queryRaw<Row[]>`${cte} SELECT id,"offerIds",available,"displayPrice",purchasable,count(*) OVER() AS total FROM filtered ORDER BY ${order} LIMIT ${q.limit} OFFSET ${(q.page-1)*q.limit}`;
   const total=rows.length?Number(rows[0].total):q.page===1?0:Number((await tx.$queryRaw<{total:bigint}[]>`${cte} SELECT count(*) AS total FROM filtered`)[0].total);
   const products=await tx.product.findMany({where:{id:{in:rows.map(r=>r.id)},...publicProductWhere},include:productInclude});
   const byId=new Map(products.map(p=>[p.id,p]));
   const items=rows.flatMap(r=>{
    const p=byId.get(r.id);if(!p)return [];
    return [{id:p.id,farmerId:p.farmerId,categoryId:p.categoryId,category:p.category,name:p.name,description:p.description,origin:p.origin,unit:p.unit,active:p.active,blocked:p.blocked,publishedAt:p.publishedAt,createdAt:p.createdAt,updatedAt:p.updatedAt,publicationStatus:'PUBLISHED',featuredRank:p.featuredRank,available:r.available,purchasable:r.purchasable,displayPrice:r.displayPrice.toString(),images:p.images.map(i=>({...i,imagePath:'/api/v1/catalog/products/'+p.id+'/images/'+i.mediaId})),prices:p.prices.filter(v=>r.offerIds.includes(v.id)).map(v=>({...v,...offerAvailability(readTiers(v.tiers),v.stockPerSale,r.available)}))}];
   });
   return {items,total,page:q.page,limit:q.limit,segment:q.segment,currency:q.currency};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async featured(actor:string,id:string,rank:number|null){
  if(rank!==null&&(!Number.isInteger(rank)||rank<0||rank>10000))throw new BadRequestException('Priorité invalide');
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   const u=await tx.user.findUnique({where:{id:actor},include:{permissions:true}});if(!u||!can(u,'catalog.manage'))throw new ForbiddenException();
   const p=await tx.product.findUnique({where:{id}});if(!p)throw new NotFoundException();
   const saved=await tx.product.update({where:{id},data:{featuredRank:rank},select:{id:true,featuredRank:true}});
   await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'PRODUCT_FEATURED_UPDATED',details:{before:p.featuredRank,after:rank}}});return saved;
  });
 }
}
