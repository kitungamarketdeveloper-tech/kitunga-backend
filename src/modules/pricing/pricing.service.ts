import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { calculate,validateTiers,validCapacity,distinctPackages,readTiers,offerAvailability,summarizeQuotes } from './pricing.policy';
import { businessDocumentsApproved } from '../customers/business-documents.policy';
import { eligibleB2B,reviewDecision } from '../customers/business.policy';
import type { PriceDto,PriceQuery,QuoteDto,ApprovalDto } from './pricing.dto';
type Tx=Prisma.TransactionClient;
import { publicProductWhere as visible } from '../catalog/publication.policy';
@Injectable()
export class PricingService {
 constructor(private readonly db:PrismaService){}
 private locked<T>(fn:(tx:Tx)=>Promise<T>){return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;return fn(tx);});}
 private async own(tx:Tx,id:string,actor:string){const p=await tx.product.findFirst({where:{id,farmerId:actor,farmer:{active:true,role:'FARMER'}}});if(!p)throw new NotFoundException();return p;}
 async history(id:string,q:PriceQuery,actor?:string){if(actor)await this.own(this.db,id,actor);else if(!await this.db.product.findUnique({where:{id}}))throw new NotFoundException();const where={productId:id};const [items,total]=await this.db.$transaction([this.db.priceVersion.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.priceVersion.count({where})]);return {items,total,page:q.page,limit:q.limit};}
 private async globalLock(tx:Tx){await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;}
 async saveManyInTransaction(tx:Tx,id:string,actor:string,prices:readonly PriceDto[]){
  await this.globalLock(tx);
  if(!distinctPackages(prices))throw new BadRequestException('Conditionnements en double ou liste invalide');
  const p=await this.own(tx,id,actor);if(p.blocked)throw new ForbiddenException();
  const c=await tx.category.findFirst({where:{id:p.categoryId,active:true,OR:[{parentId:null},{parent:{active:true}}]}});
  for(const dto of prices){
   try{validateTiers(dto.tiers);}catch{throw new BadRequestException('Paliers invalides');}
   if(!c||!c.allowedUnits.includes(p.unit)||!c.allowedUnits.includes(dto.saleUnit))throw new BadRequestException('Unité de vente non autorisée dans cette catégorie');
   if(!validCapacity(p.unit,dto.saleUnit,dto.stockPerSale))throw new BadRequestException('Facteur de conversion invalide');
  }
  const result=[];
  for(const dto of prices){
   const where={productId:id,segment:dto.segment,currency:dto.currency,saleUnit:dto.saleUnit,stockPerSale:dto.stockPerSale,current:true};
   const previous=await tx.priceVersion.findFirst({where});
   if(previous&&previous.stockUnit===p.unit&&JSON.stringify(readTiers(previous.tiers))===JSON.stringify(dto.tiers.map(t=>({minQuantity:t.minQuantity,unitAmount:t.unitAmount})))){result.push(previous);continue;}
   await tx.priceVersion.updateMany({where,data:{current:false,retiredAt:new Date()}});
   const saved=await tx.priceVersion.create({data:{productId:id,segment:dto.segment,currency:dto.currency,saleUnit:dto.saleUnit,stockUnit:p.unit,stockPerSale:dto.stockPerSale,tiers:dto.tiers.map(t=>({minQuantity:t.minQuantity,unitAmount:Number(t.unitAmount)}))}});
   await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'PRODUCT_PRICE_VERSIONED',details:{priceId:saved.id,previousPriceId:previous?.id??null,segment:saved.segment,currency:saved.currency,saleUnit:saved.saleUnit,stockPerSale:saved.stockPerSale}}});
   result.push(saved);
  }
  return result;
 }
 save(id:string,actor:string,dto:PriceDto){return this.locked(async tx=>(await this.saveManyInTransaction(tx,id,actor,[dto]))[0]);}
 saveMany(id:string,actor:string,prices:readonly PriceDto[]){return this.locked(tx=>this.saveManyInTransaction(tx,id,actor,prices));}
 retire(id:string,priceId:string,actor:string){return this.locked(async tx=>{await this.own(tx,id,actor);const r=await tx.priceVersion.updateMany({where:{id:priceId,productId:id,current:true},data:{current:false,retiredAt:new Date()}});if(!r.count)throw new NotFoundException();await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'PRODUCT_PRICE_RETIRED',details:{priceId}}});return {retired:true};});}
 async offers(id:string,segment?:string,currency?:string){
  const p=await this.db.product.findFirst({where:{id,...visible},include:{category:{select:{allowedUnits:true}},inventory:true,prices:{where:{current:true,segment,currency},orderBy:[{segment:'asc'},{currency:'asc'},{saleUnit:'asc'},{stockPerSale:'asc'}]}}});
  if(!p)throw new NotFoundException();
  const available=(p.inventory?.physical??0)-(p.inventory?.reserved??0);
  return {productId:id,stockUnit:p.unit,available,prices:p.prices.filter(x=>x.stockUnit===p.unit&&p.category.allowedUnits.includes(p.unit)&&p.category.allowedUnits.includes(x.saleUnit)).map(x=>({...x,...offerAvailability(readTiers(x.tiers),x.stockPerSale,available)}))};
 }
 // Acquire the access lock before the customer lock even when invoked from another transaction.
 async quoteManyInTransaction(tx:Tx,actor:string,lines:readonly QuoteDto[]){
  if(!lines.length||lines.length>50||new Set(lines.map(l=>l.priceId)).size!==lines.length)throw new BadRequestException('Lignes de devis invalides ou en double');
  await this.globalLock(tx);
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+actor},0))`;
  const customer=await tx.customerProfile.findFirst({where:{userId:actor,user:{active:true,role:'CUSTOMER'}},include:{pricingApproval:true}});
  if(!customer)throw new ForbiddenException();
  const prices=await tx.priceVersion.findMany({where:{id:{in:lines.map(l=>l.priceId)},current:true,product:visible},include:{product:{include:{inventory:true,category:{select:{allowedUnits:true}}}}}});
  const byId=new Map(prices.map(p=>[p.id,p]));
  const quotes=lines.map(dto=>{
   const price=byId.get(dto.priceId);
   if(!price||price.stockUnit!==price.product.unit||!price.product.category.allowedUnits.includes(price.stockUnit)||!price.product.category.allowedUnits.includes(price.saleUnit)||!validCapacity(price.stockUnit,price.saleUnit,price.stockPerSale))throw new ConflictException('Tarif indisponible');
   if(price.segment==='B2B'&&!eligibleB2B(customer,customer.pricingApproval))throw new ForbiddenException('Tarif professionnel non autorisé');
   let result;try{result=calculate(readTiers(price.tiers),dto.quantity,price.stockPerSale);}catch{throw new BadRequestException('Quantité ou montant invalide');}
   const inv=price.product.inventory,available=(inv?.physical??0)-(inv?.reserved??0);
   if(result.stockQuantity>available)throw new ConflictException('Stock insuffisant');
   return {...result,priceId:price.id,productId:price.productId,segment:price.segment,currency:price.currency,saleUnit:price.saleUnit,stockUnit:price.stockUnit,stockPerSale:price.stockPerSale,available};
  });
  let totals;try{totals=summarizeQuotes(quotes);}catch(e){if(e instanceof Error&&e.message==='STOCK_LIMIT')throw new ConflictException('Stock cumulé insuffisant');throw new BadRequestException('Devise, segment ou total incompatible');}
  return {...totals,lines:quotes.map(({available,...q})=>q)};
 }
 async quoteInTransaction(tx:Tx,actor:string,dto:QuoteDto){return (await this.quoteManyInTransaction(tx,actor,[dto])).lines[0];}
 quote(actor:string,dto:QuoteDto){return this.locked(tx=>this.quoteInTransaction(tx,actor,dto));}
 quoteMany(actor:string,lines:readonly QuoteDto[]){return this.locked(tx=>this.quoteManyInTransaction(tx,actor,lines));}
 approve(actor:string,id:string,dto:ApprovalDto){return this.locked(async tx=>{
  const u=await tx.user.findUnique({where:{id:actor},include:{permissions:true}});if(!u||!can(u,'pricing.approve'))throw new ForbiddenException();
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+id},0))`;
  const p=await tx.customerProfile.findFirst({where:{userId:id,user:{role:'CUSTOMER',active:true}},include:{pricingApproval:true}});
  if(!p)throw new NotFoundException();
  if(dto.reason.trim().length<5)throw new BadRequestException('Motif obligatoire');
  let status:string;try{status=reviewDecision(p,p.pricingApproval,dto.requestId,dto.approved);}catch{throw new ConflictException('Dossier obsolète ou décision non autorisée');}
  if(status==='APPROVED'){
   const dossier=await tx.businessDossier.findFirst({where:{id:dto.requestId,customerId:id,revision:p.businessRevision},include:{documents:{include:{media:{select:{ownerId:true,purpose:true,status:true}}}}}});
   if(!dossier||!businessDocumentsApproved(dossier.documents)||dossier.documents.some(d=>d.media.ownerId!==id||d.media.purpose!=='KYC'||d.media.status!=='READY'))throw new ConflictException('Justificatifs professionnels non approuvés');
  }
  const approval=await tx.businessPricingApproval.update({where:{customerId:id},data:{approved:status==='APPROVED',status,reason:dto.reason.trim(),reviewedAt:new Date(),reviewedBy:actor}});
  await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'B2B_PRICING_APPROVAL',details:{status,requestId:dto.requestId,revision:p.businessRevision,reason:dto.reason.trim()}}});
  return approval;
 });}
}
