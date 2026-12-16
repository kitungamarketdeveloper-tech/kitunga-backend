import { ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { CartService } from '../customers/cart.service';
import { CustomersService } from '../customers/customers.service';
import { PartnersService } from '../partners/partners.service';
import { InventoryService } from '../inventory/inventory.service';
import { MAX_QUANTITY } from '../pricing/pricing.policy';
import { can } from '../roles/permissions';
import { CheckoutExpiryService } from './checkout-expiry.service';
import { OPEN_CHECKOUT_STATES,CHECKOUT_TTL_MS,checkoutStatus,humanReference,sameCheckoutRequest,sumAmounts } from './checkout.policy';
import { ACTIVE_MISSION_STATES } from './mission.policy';
import { preparationView } from './preparation.policy';
import type { FarmerOrderQueryDto } from './preparation.dto';
import type { CheckoutDto,OrderQueryDto } from './checkout.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
const include={orders:{orderBy:{reference:'asc'},include:{missions:{where:{status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}},select:{id:true,reference:true,status:true,revision:true},take:1},preparation:true,lines:{orderBy:{id:'asc'}}}}} satisfies Prisma.CheckoutInclude;
type Batch=Prisma.CheckoutGetPayload<{include:typeof include}>;
type Order=Batch['orders'][number];
function lineView(l:Order['lines'][number]){return {...l,unitAmount:l.unitAmount.toString(),totalAmount:l.totalAmount.toString()};}
function orderView(o:Order,role:string,paymentStatus:string){
 const {pickupSnapshot,preparation,missions,...rest}=o;
 const farmName=pickupSnapshot&&typeof pickupSnapshot==='object'&&!Array.isArray(pickupSnapshot)?pickupSnapshot.farmName??null:null;
 return {...rest,farmName,...(role==='CUSTOMER'?{}:{pickupSnapshot}),subtotal:o.subtotal.toString(),lines:o.lines.map(lineView),mission:missions[0]?{reference:missions[0].reference,status:missions[0].status,...(role==='CUSTOMER'?{}:{id:missions[0].id,revision:missions[0].revision})}:null,preparation:{...preparationView(paymentStatus,preparation,role!=='CUSTOMER'),assignmentAllowed:!missions.length&&preparationView(paymentStatus,preparation).assignmentAllowed}};
}
function batchView(b:Batch,role:string){
 const {orders,subtotal,deliveryFee,totalAmount,requestId,cartId,cartRevision,...rest}=b;
 return {...rest,status:checkoutStatus(b,new Date()),subtotal:subtotal.toString(),deliveryFee:deliveryFee?.toString()??null,totalAmount:totalAmount?.toString()??null,paymentEnabled:false,orders:orders.map(o=>orderView(o,role,b.status))};
}
@Injectable()
export class OrdersService{
 constructor(private readonly db:PrismaService,private readonly carts:CartService,private readonly customers:CustomersService,private readonly partners:PartnersService,private readonly inventory:InventoryService,private readonly expiry:CheckoutExpiryService){}
 private async principal(tx:Tx,i:Identity,role:string){
  if(i.role!==role)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==role)throw new UnauthorizedException();
  if(role==='ADMIN'&&(!s.mfaVerifiedAt||!can(s.user,'orders.read')))throw new ForbiddenException();
 }
 private async lockCustomer(tx:Tx,i:Identity){
  await this.expiry.lock(tx);
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+i.userId},0))`;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
  await this.principal(tx,i,'CUSTOMER');
 }
 private async reference(tx:Tx,prefix:'KT'|'KTC'){
  const rows=prefix==='KT'?await tx.$queryRaw<{n:bigint}[]>`SELECT nextval('kitunga_order_reference_seq') AS n`:await tx.$queryRaw<{n:bigint}[]>`SELECT nextval('kitunga_checkout_reference_seq') AS n`;
  return humanReference(prefix,rows[0].n);
 }
 create(i:Identity,d:CheckoutDto){return this.db.$transaction(async tx=>{
  await this.lockCustomer(tx,i);
  const previous=await tx.checkout.findUnique({where:{customerId_requestId:{customerId:i.userId,requestId:d.requestId}},include});
  if(previous){if(!sameCheckoutRequest(previous,d))throw new ConflictException('Référence de validation déjà utilisée avec des paramètres différents');return {...batchView(previous,'CUSTOMER'),replayed:true};}
  const open=await tx.checkout.findFirst({where:{customerId:i.userId,status:{in:OPEN_CHECKOUT_STATES}}});
  if(open){
   if(open.expiresAt>new Date())throw new ConflictException('Un checkout est déjà en cours');
   await this.expiry.closeInTransaction(tx,open.id,'EXPIRED');
  }
  const validated=await this.carts.quoteForCheckoutInTransaction(tx,i,d,d.expectedRevision);
  if(validated.revision>=MAX_QUANTITY)throw new ConflictException('Limite de révision du panier');
  const deliverySnapshot=await this.customers.snapshotInTransaction(tx,i.userId,d.addressId);
  const quote=validated.quote;
  const products=await tx.product.findMany({where:{id:{in:quote.stockRequirements.map(s=>s.productId)}},select:{id:true,farmerId:true,name:true,description:true,origin:true,unit:true,category:{select:{id:true,name:true,code:true}}}});
  const byId=new Map(products.map(p=>[p.id,p]));
  const farmerIds=[...new Set(products.map(p=>p.farmerId))].sort();
  const id=randomUUID(),expiresAt=new Date(Date.now()+CHECKOUT_TTL_MS);
  const checkout=await tx.checkout.create({data:{id,reference:await this.reference(tx,'KTC'),customerId:i.userId,cartId:validated.cartId,cartRevision:validated.revision,requestId:d.requestId,segment:d.segment,currency:d.currency,addressId:d.addressId,deliverySnapshot,subtotal:BigInt(quote.totalAmount),expiresAt}});
  for(const farmerId of farmerIds){
   const pickupSnapshot=await this.partners.pickupSnapshotInTransaction(tx,farmerId);
   const lines=quote.lines.filter(l=>byId.get(l.productId)?.farmerId===farmerId);
   const subtotal=sumAmounts(lines.map(l=>l.totalAmount));
   await tx.farmerOrder.create({data:{reference:await this.reference(tx,'KT'),checkoutId:id,farmerId,pickupSnapshot,subtotal,lines:{create:lines.map(l=>{
    const p=byId.get(l.productId)!;
    return {productId:l.productId,priceId:l.priceId,productSnapshot:{name:p.name,description:p.description,origin:p.origin,unit:p.unit,category:p.category},saleUnit:l.saleUnit,stockUnit:l.stockUnit,stockPerSale:l.stockPerSale,quantity:l.quantity,stockQuantity:l.stockQuantity,tierMinQuantity:l.tierMinQuantity,unitAmount:BigInt(l.unitAmount),totalAmount:BigInt(l.totalAmount)};
   })}}});
  }
  if(products.length!==quote.stockRequirements.length||!farmerIds.length)throw new ConflictException('Composition de commande incohérente');
  const holds=await this.inventory.reserveManyInTransaction(tx,quote.stockRequirements.map(s=>({productId:s.productId,quantity:s.stockQuantity,reference:'checkout:'+id+':'+s.productId,expiresAt})));
  await tx.checkoutHold.createMany({data:holds.map(h=>({checkoutId:id,reservationId:h.id}))});
  await tx.cartLine.deleteMany({where:{cartId:validated.cartId}});
  await tx.shoppingCart.update({where:{id:validated.cartId},data:{revision:{increment:1}}});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:i.userId,action:'CHECKOUT_CREATED',details:{checkoutId:id,reference:checkout.reference,orderCount:farmerIds.length,subtotal:quote.totalAmount,currency:d.currency}}});
  const saved=await tx.checkout.findUniqueOrThrow({where:{id},include});return {...batchView(saved,'CUSTOMER'),replayed:false};
 },{timeout:20000});}
 cancel(i:Identity,id:string){return this.db.$transaction(async tx=>{
  await this.lockCustomer(tx,i);await this.expiry.closeInTransaction(tx,id,'CANCELLED',i.userId);
  return batchView(await tx.checkout.findUniqueOrThrow({where:{id},include}),'CUSTOMER');
 });}
 async list(i:Identity,q:OrderQueryDto,role:'CUSTOMER'|'ADMIN'){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,role);
   const where:Prisma.CheckoutWhereInput={...(role==='CUSTOMER'?{customerId:i.userId}:{}),status:q.status,...(q.reference?{OR:[{reference:{contains:q.reference,mode:'insensitive'}},{orders:{some:{reference:{contains:q.reference,mode:'insensitive'}}}}]}:{})};
   const [rows,total]=await Promise.all([tx.checkout.findMany({where,include,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.checkout.count({where})]);
   return {items:rows.map(b=>batchView(b,role)),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async detail(i:Identity,id:string,role:'CUSTOMER'|'ADMIN'){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,role);
   const b=await tx.checkout.findFirst({where:{id,...(role==='CUSTOMER'?{customerId:i.userId}:{})},include});if(!b)throw new NotFoundException();return batchView(b,role);
  });
 }
 async farmerList(i:Identity,q:FarmerOrderQueryDto){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,'FARMER');
   const prep=q.preparationStatus;
   const preparationFilter:Prisma.FarmerOrderWhereInput=!prep?{}:prep==='WAITING_PAYMENT'?{preparation:{is:null},checkout:{status:{not:'PAID_ESCROW'}}}:prep==='PENDING'?{preparation:{is:null},checkout:{status:'PAID_ESCROW'}}:{preparation:{is:{status:prep}}};
   const where:Prisma.FarmerOrderWhereInput={farmerId:i.userId,AND:[{checkout:{status:q.status}},preparationFilter],...(q.reference?{reference:{contains:q.reference,mode:'insensitive'}}:{})};
   const [rows,total]=await Promise.all([tx.farmerOrder.findMany({where,include:{missions:{where:{status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}},select:{id:true,reference:true,status:true,revision:true},take:1},preparation:true,lines:{orderBy:{id:'asc'}},checkout:{select:{status:true,expiresAt:true,currency:true,segment:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.farmerOrder.count({where})]);
   return {items:rows.map(({checkout,...o})=>({...orderView(o,'FARMER',checkout.status),...checkout,status:checkoutStatus(checkout,new Date()),preparationAllowed:preparationView(checkout.status,o.preparation,true).preparationAllowed})),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async farmerDetail(i:Identity,id:string){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,'FARMER');
   const row=await tx.farmerOrder.findFirst({where:{id,farmerId:i.userId},include:{missions:{where:{status:{in:[...ACTIVE_MISSION_STATES,'DELIVERED']}},select:{id:true,reference:true,status:true,revision:true},take:1},preparation:true,lines:{orderBy:{id:'asc'}},checkout:{select:{status:true,expiresAt:true,currency:true,segment:true}}}});if(!row)throw new NotFoundException();
   const {checkout,...o}=row;return {...orderView(o,'FARMER',checkout.status),...checkout,status:checkoutStatus(checkout,new Date()),preparationAllowed:preparationView(checkout.status,o.preparation,true).preparationAllowed};
  });
 }
}
