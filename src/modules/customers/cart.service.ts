import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { publicProductWhere } from '../catalog/publication.policy';
import { validCapacity,MAX_QUANTITY } from '../pricing/pricing.policy';
import { PricingService } from '../pricing/pricing.service';
import { eligibleB2B } from './business.policy';
import { cartCalculation,cartTotal,MAX_CART_LINES,packageIdentity,sameRevision,stockDemand,stockEnough } from './cart.policy';
import type { MarketContextDto } from '../catalog/market-query.dto';
import type { CartLineDto,CartRevisionDto } from './cart.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
type Context=Pick<MarketContextDto,'segment'|'currency'>;
const productSelect={id:true,farmerId:true,name:true,unit:true,category:{select:{allowedUnits:true}},farmer:{select:{partnerProfiles:{where:{role:'FARMER'},select:{farmName:true}}}},inventory:{select:{physical:true,reserved:true}},images:{orderBy:{position:'asc'},take:1,select:{mediaId:true}},prices:{where:{current:true}}} satisfies Prisma.ProductSelect;
type ProductView=Prisma.ProductGetPayload<{select:typeof productSelect}>;
@Injectable()
export class CartService{
 constructor(private readonly db:PrismaService,private readonly pricing:PricingService){}
 private key(i:Identity,c:Context){return {customerId:i.userId,segment:c.segment,currency:c.currency};}
 private async principal(tx:Tx,i:Identity){
  if(i.role!=='CUSTOMER')throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},select:{userId:true,revokedAt:true,expiresAt:true,user:{select:{active:true,role:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!=='CUSTOMER')throw new UnauthorizedException();
  const p=await tx.customerProfile.findUnique({where:{userId:i.userId},include:{pricingApproval:true}});
  if(!p)throw new NotFoundException('Profil acheteur absent');return p;
 }
 private async lock(tx:Tx,i:Identity){
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+i.userId},0))`;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
  return this.principal(tx,i);
 }
 private find(tx:Tx,i:Identity,c:Context){return tx.shoppingCart.findUnique({where:{customerId_segment_currency:this.key(i,c)},include:{lines:{include:{price:true},orderBy:[{createdAt:'asc'},{id:'asc'}]}}});}
 private assertRevision(actual:number,expected:number){if(!sameRevision(actual,expected))throw new ConflictException('Panier modifié, actualisez son contenu');}
 private async bump(tx:Tx,id:string,revision:number){if(revision>=MAX_QUANTITY)throw new ConflictException('Limite de révision du panier');await tx.shoppingCart.update({where:{id},data:{revision:{increment:1}}});}
 private validOffer(p:ProductView,v:ProductView['prices'][number],c:Context){return v.current&&v.segment===c.segment&&v.currency===c.currency&&v.stockUnit===p.unit&&p.category.allowedUnits.includes(p.unit)&&p.category.allowedUnits.includes(v.saleUnit)&&validCapacity(p.unit,v.saleUnit,v.stockPerSale);}
 private available(p:ProductView){return (p.inventory?.physical??0)-(p.inventory?.reserved??0);}
 private async view(tx:Tx,i:Identity,c:Context,eligible:boolean){
  const cart=await this.find(tx,i,c),rows=cart?.lines??[];
  const products=await tx.product.findMany({where:{id:{in:rows.map(l=>l.productId)},...publicProductWhere},select:productSelect});
  const byId=new Map(products.map(p=>[p.id,p])),demand=stockDemand(rows);
  const lines=rows.map(l=>{
   const base={id:l.id,productId:l.productId,priceId:l.priceId,saleUnit:l.saleUnit,stockPerSale:l.stockPerSale,quantity:l.quantity,createdAt:l.createdAt};
   const p=byId.get(l.productId);
   if(!p)return {...base,farmerId:null,farmName:null,product:null,currentPriceId:null,accepted:null,current:null,available:null,issues:['PRODUCT_UNAVAILABLE']};
   const v=p.prices.find(v=>packageIdentity(v)===packageIdentity(l)&&this.validOffer(p,v,c)),issues:string[]=[];
   const accepted=cartCalculation(l.price.tiers,l.quantity,l.stockPerSale).calculation;
   const computed=v?cartCalculation(v.tiers,l.quantity,v.stockPerSale):null;
   if(!v)issues.push('OFFER_UNAVAILABLE');else{
    if(v.id!==l.priceId)issues.push('PRICE_CHANGED');
    if(computed?.issue)issues.push(computed.issue);
   }
   const available=this.available(p);
   if(!stockEnough(demand.get(l.productId)??0n,available))issues.push('INSUFFICIENT_STOCK');
   if(!eligible)issues.push('B2B_NOT_APPROVED');
   return {...base,farmerId:p.farmerId,farmName:p.farmer.partnerProfiles[0]?.farmName??null,product:{id:p.id,name:p.name,unit:p.unit,imagePath:p.images[0]?'/api/v1/catalog/products/'+p.id+'/images/'+p.images[0].mediaId:null},currentPriceId:v?.id??null,accepted,current:computed?.calculation??null,available,issues};
  });
  const allCalculated=lines.every(l=>l.current!==null),indicativeSubtotal=allCalculated?cartTotal(lines.map(l=>l.current!.totalAmount)):null;
  const canCheckout=lines.length>0&&lines.every(l=>!l.issues.length)&&indicativeSubtotal!==null;
  const groups=[...new Set(lines.map(l=>l.farmerId))].map(farmerId=>{
   const group=lines.filter(l=>l.farmerId===farmerId);
   return {farmerId,farmName:group[0].farmName,lineIds:group.map(l=>l.id),indicativeSubtotal:group.every(l=>l.current!==null)?cartTotal(group.map(l=>l.current!.totalAmount)):null};
  });
  return {id:cart?.id??null,revision:cart?.revision??0,segment:c.segment,currency:c.currency,segmentEligible:eligible,lineCount:lines.length,lines,groups,indicativeSubtotal,subtotal:canCheckout?indicativeSubtotal:null,canCheckout,issues:allCalculated&&indicativeSubtotal===null?['AMOUNT_LIMIT']:[],deliveryFee:null,updatedAt:cart?.updatedAt??null};
 }
 async get(i:Identity,c:Context){return this.db.$transaction(async tx=>{const p=await this.principal(tx,i);return this.view(tx,i,c,c.segment==='B2C'||!!eligibleB2B(p,p.pricingApproval));},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 setLine(i:Identity,d:CartLineDto){return this.db.$transaction(async tx=>{
  const customer=await this.lock(tx,i),eligible=d.segment==='B2C'||!!eligibleB2B(customer,customer.pricingApproval);
  if(!eligible)throw new ForbiddenException('Tarif professionnel non autorisé');
  const cart=await this.find(tx,i,d);this.assertRevision(cart?.revision??0,d.expectedRevision);
  const price=await tx.priceVersion.findFirst({where:{id:d.priceId,current:true,segment:d.segment,currency:d.currency,product:publicProductWhere},include:{product:{select:productSelect}}});
  if(!price||!this.validOffer(price.product,price,d))throw new ConflictException('Tarif indisponible ou modifié');
  const calc=cartCalculation(price.tiers,d.quantity,price.stockPerSale);
  if(!calc.calculation)throw new BadRequestException(calc.issue==='MINIMUM_QUANTITY'?'Quantité minimale non atteinte':'Quantité ou montant invalide');
  const rows=cart?.lines??[],old=rows.find(l=>packageIdentity(l)===packageIdentity(price));
  if(!old&&rows.length>=MAX_CART_LINES)throw new ConflictException('Maximum de 50 lignes');
  const proposed=[...rows.filter(l=>l.id!==old?.id),{productId:price.productId,quantity:d.quantity,stockPerSale:price.stockPerSale}];
  if(!stockEnough(stockDemand(proposed).get(price.productId)??0n,this.available(price.product)))throw new ConflictException('Stock cumulé insuffisant');
  if(old?.priceId===price.id&&old.quantity===d.quantity)return this.view(tx,i,d,eligible);
  const c=cart??await tx.shoppingCart.create({data:this.key(i,d)});
  const data={priceId:price.id,quantity:d.quantity};
  if(old)await tx.cartLine.update({where:{id:old.id},data});
  else await tx.cartLine.create({data:{cartId:c.id,productId:price.productId,saleUnit:price.saleUnit,stockPerSale:price.stockPerSale,...data}});
  await this.bump(tx,c.id,c.revision);
  return this.view(tx,i,d,eligible);
 });}
 remove(i:Identity,d:CartRevisionDto,lineId?:string){return this.db.$transaction(async tx=>{
  const customer=await this.lock(tx,i),eligible=d.segment==='B2C'||!!eligibleB2B(customer,customer.pricingApproval);
  const cart=await this.find(tx,i,d);this.assertRevision(cart?.revision??0,d.expectedRevision);
  if(cart){
   const result=await tx.cartLine.deleteMany({where:{cartId:cart.id,...(lineId?{id:lineId}:{})}});
   if(result.count)await this.bump(tx,cart.id,cart.revision);
  }
  return this.view(tx,i,d,eligible);
 });}
 // Checkout must invoke this helper in its own transaction before reservation/order creation.
 async quoteForCheckoutInTransaction(tx:Tx,i:Identity,c:Context,expectedRevision:number){
  const customer=await this.lock(tx,i),eligible=c.segment==='B2C'||!!eligibleB2B(customer,customer.pricingApproval);
  const view=await this.view(tx,i,c,eligible);this.assertRevision(view.revision,expectedRevision);
  if(!view.id||!view.canCheckout)throw new ConflictException('Panier non validable, actualisez son contenu');
  const quote=await this.pricing.quoteManyInTransaction(tx,i.userId,view.lines.map(l=>({priceId:l.priceId,quantity:l.quantity})));
  return {cartId:view.id,revision:view.revision,quote,groups:view.groups};
 }
}
