import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { calculate,validateTiers } from './pricing.policy';
import { businessDocumentsApproved } from '../customers/business-documents.policy';
import { eligibleB2B,reviewDecision } from '../customers/business.policy';
import type { PriceDto,PriceQuery,QuoteDto,ApprovalDto } from './pricing.dto';
type Tx=Prisma.TransactionClient;
const visible:Prisma.ProductWhereInput={active:true,blocked:false,farmer:{active:true,role:'FARMER'},category:{active:true,OR:[{parentId:null},{parent:{active:true}}]}};
@Injectable()
export class PricingService {
 constructor(private readonly db:PrismaService){}
 private locked<T>(fn:(tx:Tx)=>Promise<T>){return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;return fn(tx);});}
 private async own(tx:Tx,id:string,actor:string){const p=await tx.product.findFirst({where:{id,farmerId:actor,farmer:{active:true,role:'FARMER'}}});if(!p)throw new NotFoundException();return p;}
 async history(id:string,q:PriceQuery,actor?:string){if(actor)await this.own(this.db,id,actor);else if(!await this.db.product.findUnique({where:{id}}))throw new NotFoundException();const where={productId:id};const [items,total]=await this.db.$transaction([this.db.priceVersion.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.priceVersion.count({where})]);return {items,total,page:q.page,limit:q.limit};}
 save(id:string,actor:string,dto:PriceDto){try{validateTiers(dto.tiers);}catch{throw new BadRequestException('Paliers invalides');}return this.locked(async tx=>{const p=await this.own(tx,id,actor);if(p.blocked)throw new ForbiddenException();const c=await tx.category.findFirst({where:{id:p.categoryId,active:true,OR:[{parentId:null},{parent:{active:true}}]}});if(!c||!c.allowedUnits.includes(p.unit)||!c.allowedUnits.includes(dto.saleUnit))throw new BadRequestException('Unité de vente non autorisée dans cette catégorie');if(dto.saleUnit===p.unit&&dto.stockPerSale!==1)throw new BadRequestException('Conversion identique: facteur 1 obligatoire');const where={productId:id,segment:dto.segment,currency:dto.currency,saleUnit:dto.saleUnit,current:true};await tx.priceVersion.updateMany({where,data:{current:false,retiredAt:new Date()}});return tx.priceVersion.create({data:{productId:id,segment:dto.segment,currency:dto.currency,saleUnit:dto.saleUnit,stockUnit:p.unit,stockPerSale:dto.stockPerSale,tiers:dto.tiers.map(t=>({minQuantity:t.minQuantity,unitAmount:Number(t.unitAmount)}))}});});}
 retire(id:string,priceId:string,actor:string){return this.locked(async tx=>{await this.own(tx,id,actor);const r=await tx.priceVersion.updateMany({where:{id:priceId,productId:id,current:true},data:{current:false,retiredAt:new Date()}});if(!r.count)throw new NotFoundException();return {retired:true};});}
 async offers(id:string){const p=await this.db.product.findFirst({where:{id,...visible},include:{category:{select:{allowedUnits:true}},inventory:true,prices:{where:{current:true}}}});if(!p)throw new NotFoundException();return {productId:id,stockUnit:p.unit,available:(p.inventory?.physical??0)-(p.inventory?.reserved??0),prices:p.prices.filter(x=>x.stockUnit===p.unit&&p.category.allowedUnits.includes(p.unit)&&p.category.allowedUnits.includes(x.saleUnit))};}
 // Internal transaction-aware quote for future checkout. No stock reservation or price guarantee here.
 async quoteInTransaction(tx:Tx,actor:string,dto:QuoteDto){await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`customer:${actor}`},0))`;const customer=await tx.customerProfile.findFirst({where:{userId:actor,user:{active:true,role:'CUSTOMER'}},include:{pricingApproval:true}});if(!customer)throw new ForbiddenException();const price=await tx.priceVersion.findFirst({where:{id:dto.priceId,current:true,product:visible},include:{product:{include:{inventory:true,category:{select:{allowedUnits:true}}}}}});if(!price||price.stockUnit!==price.product.unit||!price.product.category.allowedUnits.includes(price.stockUnit)||!price.product.category.allowedUnits.includes(price.saleUnit))throw new ConflictException('Tarif indisponible');if(price.segment==='B2B'){if(!eligibleB2B(customer,customer.pricingApproval))throw new ForbiddenException('Tarif professionnel non autorisé');}let result;try{result=calculate((price.tiers as unknown as {minQuantity:number;unitAmount:number}[]).map(t=>({minQuantity:t.minQuantity,unitAmount:String(t.unitAmount)})),dto.quantity,price.stockPerSale);}catch{throw new BadRequestException('Quantité ou montant invalide');}const inv=price.product.inventory;if(result.stockQuantity>(inv?inv.physical-inv.reserved:0))throw new ConflictException('Stock insuffisant');return {...result,priceId:price.id,productId:price.productId,segment:price.segment,currency:price.currency,saleUnit:price.saleUnit,stockUnit:price.stockUnit};}
 quote(actor:string,dto:QuoteDto){return this.locked(tx=>this.quoteInTransaction(tx,actor,dto));}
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
