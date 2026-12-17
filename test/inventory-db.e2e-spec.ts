import { MissionDelaySweep } from '../src/modules/alerts/mission-delay-sweep';
import { GpsStationarySweep } from '../src/modules/alerts/gps-stationary-sweep';
import { GpsSignalSweep } from '../src/modules/alerts/gps-signal-sweep';
import { AuditService } from '../src/modules/audit/audit.service';
import { RegistersService } from '../src/modules/registers/registers.service';
import { DashboardService } from '../src/modules/dashboard/dashboard.service';
import { RiderPayService } from '../src/modules/rider-pay/rider-pay.service';
import { AlertsService } from '../src/modules/alerts/alerts.service';
import { DisputesService } from '../src/modules/disputes/disputes.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { SupportService } from '../src/modules/support/support.service';
import { ReconciliationService } from '../src/modules/reconciliation/reconciliation.service';
import { ReconciliationPoller } from '../src/modules/reconciliation/reconciliation-poller';
import type { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { FinancialPinService } from '../src/modules/auth/financial-pin.service';
import { financialPinScope } from '../src/modules/auth/financial-pin.policy';
import type { SmsSender } from '../src/modules/auth/sms.service';
import { DisbursementService } from '../src/modules/disbursements/disbursement.service';
import { ConfiguredDisbursementProvider,type DisbursementRequest } from '../src/modules/disbursements/disbursement.provider';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/database/prisma.service';
import { EscrowService } from '../src/modules/escrow/escrow.service';
import { digest } from '../src/modules/auth/auth.crypto';
import { otpScope } from '../src/modules/orders/delivery-confirmation.policy';
import { PaymentService } from '../src/modules/payments/payment.service';
import { ConfiguredPaymentProvider,type PaymentRequest } from '../src/modules/payments/payment.provider';
import { webhookSignature,type ProviderResult } from '../src/modules/payments/payment.policy';
import type { Environment } from '../src/config/environment';
import { WalletService } from '../src/modules/wallet/wallet.service';
import { CommissionService } from '../src/modules/wallet/commission.service';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import type { JournalInput } from '../src/modules/ledger/ledger.policy';
import { DeliveryConfirmationService } from '../src/modules/orders/delivery-confirmation.service';
import type { AuthRateLimit } from '../src/modules/auth/rate-limit.service';
import { TrackingService } from '../src/modules/orders/tracking.service';
import { GoogleRoutesService } from '../src/modules/orders/google-routes.service';
import { RoutingService } from '../src/modules/orders/routing.service';
import type { RedisService } from '../src/database/redis.service';
import { MissionsService } from '../src/modules/orders/missions.service';
import { RiderOperationService } from '../src/modules/partners/rider-operation.service';
import { PreparationService } from '../src/modules/orders/preparation.service';
import { DeliveryService } from '../src/modules/orders/delivery.service';
import { OrderGeographyService } from '../src/modules/orders/order-geography.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { CheckoutExpiryService } from '../src/modules/orders/checkout-expiry.service';
import { CustomersService } from '../src/modules/customers/customers.service';
import { PartnersService } from '../src/modules/partners/partners.service';
import { CartService } from '../src/modules/customers/cart.service';
import { FavoritesService } from '../src/modules/customers/favorites.service';
import { FavoritesQuery } from '../src/modules/customers/favorites.dto';
import { MarketSearchService } from '../src/modules/catalog/market-search.service';
import { MarketQuery } from '../src/modules/catalog/market-query.dto';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
const enabled=process.env.RUN_DB_INTEGRATION==='1';
(enabled?describe:describe.skip)('Inventory PostgreSQL integration (disposable CI database)',()=>{
 let db:PrismaService,svc:InventoryService,farmerId:string,categoryId:string,mediaId:string;
 const future=()=>new Date(Date.now()+60000);
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(url.pathname!=='/kitunga_inventory_ci'||!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('Use the disposable local inventory CI database only');
  db=new PrismaService();await db.$connect();svc=new InventoryService(db);
  const farmer=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'test-only-unusable',role:'FARMER'}});
  farmerId=farmer.id;
  const category=await db.category.findUniqueOrThrow({where:{code:'LEGUMES'}});categoryId=category.id;
  await db.partnerProfile.create({data:{userId:farmerId,role:'FARMER',firstName:'Test',lastName:'Farmer',farmName:'CI farm',pickupCity:'Kinshasa',commune:'Nsele',address:'CI address'}});
  const media=await db.media.create({data:{ownerId:farmerId,purpose:'PRODUCT',bucket:'ci-only',key:'ci/'+randomUUID(),mime:'image/webp',size:100,sha256:'a'.repeat(64),status:'READY'}});
  mediaId=media.id;
  // Fixture only: compliance approval is inserted directly, exercising the KYC trigger.
  await db.kycRequest.create({data:{userId:farmerId,role:'FARMER',revision:1,policyVersion:2,status:'APPROVED',evidenceReference:randomUUID(),profileSnapshot:{},reviewedBy:'ci-admin',reviewedAt:new Date(),reviewReason:'Test fixture'}});
 },30000);
 afterAll(async()=>{if(db)await db.$disconnect();});
 async function product(stock:number){
  const p=await db.product.create({data:{farmerId,categoryId,name:'CI product',description:'CI fixture',origin:'Kinshasa',unit:'KG',active:true,publishedAt:new Date(),images:{create:{mediaId,position:0}}}});
  if(stock)await svc.adjust(p.id,farmerId,stock,'Initial stock',randomUUID());return p.id;
 }
 it('serializes concurrent adjustments with the same key and rejects a changed payload',async()=>{
  const id=await product(10),key=randomUUID();
  const rs=await Promise.all([svc.adjust(id,farmerId,5,'New harvest',key),svc.adjust(id,farmerId,5,'New harvest',key)]);
  expect(rs.map(r=>r.replayed).sort()).toEqual([false,true]);
  expect(rs[0].movementId).toBe(rs[1].movementId);expect((await svc.read(id)).physical).toBe(15);
  await expect(svc.adjust(id,farmerId,6,'New harvest',key)).rejects.toThrow('Référence utilisée');
  expect(await db.stockMovement.count({where:{productId:id,kind:'ADJUST'}})).toBe(2);
 },20000);
 it('prevents overselling under concurrent reservation attempts',async()=>{
  const id=await product(10),expiry=future();
  const rs=await Promise.allSettled([svc.reserve(id,randomUUID(),7,expiry),svc.reserve(id,randomUUID(),7,expiry)]);
  expect(rs.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(await svc.read(id)).toMatchObject({physical:10,reserved:7,available:3});
 },20000);
 it('rolls back every line if one product in a batch is unavailable',async()=>{
  const ids=[await product(10),await product(10)].sort(),refs=[randomUUID(),randomUUID()],expiry=future();
  await expect(db.$transaction(tx=>svc.reserveManyInTransaction(tx,[{productId:ids[0],reference:refs[0],quantity:4,expiresAt:expiry},{productId:ids[1],reference:refs[1],quantity:11,expiresAt:expiry}]))).rejects.toThrow();
  expect((await svc.read(ids[0])).reserved).toBe(0);expect(await db.stockReservation.count({where:{reference:{in:refs}}})).toBe(0);
 },20000);
 it('makes settlement idempotent and rejects terminal changes',async()=>{
  const id=await product(10),ref=randomUUID();await svc.reserve(id,ref,4,future());
  const rs=await Promise.all([svc.settle(ref,'CONSUME'),svc.settle(ref,'CONSUME')]);
  expect(rs[0].settledAt?.getTime()).toBe(rs[1].settledAt?.getTime());
  expect(await svc.read(id)).toMatchObject({physical:6,reserved:0,available:6});
  await expect(svc.settle(ref,'RELEASE')).rejects.toThrow();
  expect(await db.stockMovement.count({where:{productId:id,kind:'CONSUME'}})).toBe(1);
 },20000);
 it('rejects a direct reserved balance inconsistency at commit',async()=>{
  const id=await product(10);
  await expect(db.inventory.update({where:{productId:id},data:{reserved:1}})).rejects.toThrow();
  expect((await svc.read(id)).reserved).toBe(0);
 });
 it('releases an expired hold without changing physical stock',async()=>{
  const id=await product(10),ref=randomUUID();await svc.reserve(id,ref,3,new Date(Date.now()+1000));
  await new Promise(resolve=>setTimeout(resolve,1100));await svc.expireBatch();
  expect(await svc.read(id)).toMatchObject({physical:10,reserved:0,available:10});
  expect(await db.stockReservation.findUnique({where:{reference:ref}})).toMatchObject({status:'EXPIRED',settledAt:expect.any(Date)});
 },20000);
 it('allows multiple capacities, preserves versions and checks aggregate stock across offers',async()=>{
  const id=await product(100),pricing=new PricingService(db);
  const dto={segment:'B2C',currency:'USD',saleUnit:'SAC',stockPerSale:20,tiers:[{minQuantity:1,unitAmount:'4000'},{minQuantity:3,unitAmount:'3800'}]};
  const [a,b]=await pricing.saveMany(id,farmerId,[dto,{...dto,stockPerSale:50,tiers:[{minQuantity:1,unitAmount:'9000'}]}]);
  expect(a.id).not.toBe(b.id);expect((await pricing.save(id,farmerId,dto)).id).toBe(a.id);
  const customer=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'test-only',role:'CUSTOMER',customerProfile:{create:{displayName:'CI buyer'}}}});
  const quote=await pricing.quoteMany(customer.id,[{priceId:a.id,quantity:2},{priceId:b.id,quantity:1}]);
  expect(quote).toMatchObject({totalAmount:'17000',stockRequirements:[{productId:id,stockQuantity:90}]});
  await expect(pricing.quoteMany(customer.id,[{priceId:a.id,quantity:3},{priceId:b.id,quantity:1}])).rejects.toThrow('Stock cumulé');
  const c=await pricing.save(id,farmerId,{...dto,tiers:[{minQuantity:1,unitAmount:'4100'}]});
  expect(c.id).not.toBe(a.id);expect((await db.priceVersion.findUniqueOrThrow({where:{id:a.id}})).current).toBe(false);
  expect((await db.priceVersion.findUniqueOrThrow({where:{id:b.id}})).current).toBe(true);
  await expect(pricing.quote(customer.id,{priceId:a.id,quantity:1})).rejects.toThrow('Tarif indisponible');
  const wholesale=await pricing.save(id,farmerId,{...dto,segment:'B2B'});
  await expect(pricing.quote(customer.id,{priceId:wholesale.id,quantity:3})).rejects.toThrow('Tarif professionnel non autorisé');
  expect((await svc.read(id)).reserved).toBe(0);
 },20000);
 it('rejects a batch with an invalid capacity without saving any price',async()=>{
  const id=await product(10),pricing=new PricingService(db),dto={segment:'B2C',currency:'USD',saleUnit:'SAC',stockPerSale:2,tiers:[{minQuantity:1,unitAmount:'100'}]};
  await expect(pricing.saveMany(id,farmerId,[dto,{...dto,saleUnit:'KG',stockPerSale:2}])).rejects.toThrow('Facteur de conversion');
  expect(await db.priceVersion.count({where:{productId:id}})).toBe(0);
 });
 it('searches French accents, filters matching offers and sorts by initial price',async()=>{
  const a=await product(100),b=await product(1),c=await product(100),pricing=new PricingService(db),market=new MarketSearchService(db);
  await db.product.update({where:{id:a},data:{name:'Épinards Frais CI-MARKET',origin:'Nsele'}});
  await db.product.update({where:{id:b},data:{name:'Epinards CI-MARKET',origin:'Nsele'}});
  await db.product.update({where:{id:c},data:{name:'Épinards CI-MARKET',origin:'Nsele'}});
  const dto={segment:'B2B',currency:'USD',saleUnit:'SAC',stockPerSale:20,tiers:[{minQuantity:2,unitAmount:'4000'}]};
  await pricing.saveMany(a,farmerId,[dto,{...dto,currency:'CDF',tiers:[{minQuantity:1,unitAmount:'100'}]},{...dto,saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'10'}]}]);
  await pricing.save(b,farmerId,{...dto,tiers:[{minQuantity:1,unitAmount:'1000'}]});
  await pricing.save(c,farmerId,{...dto,segment:'B2C'});
  const q=Object.assign(new MarketQuery(),{search:'epinards CI-MARKET',segment:'B2B',currency:'USD',saleUnit:'SAC',availability:'IN_STOCK',sort:'price_asc'});
  const res=await market.list(q);expect(res.total).toBe(1);expect(res.items[0]).toMatchObject({id:a,displayPrice:'4000',available:100,purchasable:true});expect(res.items[0].prices).toHaveLength(1);
  expect((await market.list({...q,availability:'OUT_OF_STOCK'})).items.map(p=>p.id)).toEqual([b]);
  expect((await market.list({...q,maxPrice:'3999'})).total).toBe(0);
  expect((await market.list({...q,page:2})).total).toBe(1);
  expect((await market.list({...q,search:'%'})).total).toBe(0);
  const admin=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'ADMIN',superAdmin:true}});
  await market.featured(admin.id,a,1);expect((await market.list(q,true)).items.map(p=>p.id)).toEqual([a]);
  await db.product.update({where:{id:a},data:{blocked:true,active:false}});expect((await market.list(q,true)).total).toBe(0);
 },20000);
 it('synchronizes favorites by account, supports idempotent changes and masks blocked products',async()=>{
  const favorites=new FavoritesService(db),pricing=new PricingService(db),id=await product(30);
  async function buyer(){
   const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'CUSTOMER',customerProfile:{create:{displayName:'Favorite buyer'}}}});
   const session=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}});
   return {userId:u.id,role:u.role,phone:u.phone,sessionId:session.id};
  }
  const a=await buyer(),b=await buyer(),other=await db.session.create({data:{userId:a.userId,expiresAt:new Date(Date.now()+600000)}});
  const a2={...a,sessionId:other.id};
  await pricing.saveMany(id,farmerId,[{segment:'B2C',currency:'USD',saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'200'}]},{segment:'B2B',currency:'USD',saleUnit:'SAC',stockPerSale:20,tiers:[{minQuantity:2,unitAmount:'4000'}]}]);
  const saved=await Promise.all([favorites.add(a,id),favorites.add(a2,id)]);
  expect(saved[0].createdAt).toEqual(saved[1].createdAt);
  expect(await db.customerFavorite.count({where:{customerId:a.userId}})).toBe(1);
  expect((await favorites.status(a2,[id])).items).toEqual([{productId:id,favorite:true}]);
  expect((await favorites.status(b,[id])).items).toEqual([{productId:id,favorite:false}]);
  const q=new FavoritesQuery();
  expect((await favorites.list(a,q)).items[0]).toMatchObject({productId:id,status:'AVAILABLE',purchasable:true,product:{displayPrice:'200'}});
  expect((await favorites.list(a,{...q,segment:'B2B'})).items[0]).toMatchObject({productId:id,status:'OUT_OF_STOCK',purchasable:false,segmentEligible:false,product:{displayPrice:'4000'}});
  expect((await favorites.list(a,{...q,currency:'CDF'})).items[0]).toMatchObject({status:'NO_OFFER',product:{displayPrice:null}});
  await db.product.update({where:{id},data:{active:false,blocked:true}});
  expect((await favorites.list(a,q)).items[0]).toMatchObject({productId:id,status:'UNAVAILABLE',product:null});
  await expect(favorites.add(b,id)).rejects.toThrow('Produit indisponible');
  await favorites.remove(b,id);expect((await favorites.list(a,q)).total).toBe(1);
  await favorites.remove(a2,id);await favorites.remove(a,id);expect((await favorites.list(a,q)).total).toBe(0);
  await db.session.update({where:{id:a.sessionId},data:{revokedAt:new Date()}});
  await expect(favorites.status(a,[id])).rejects.toThrow();
 },20000);
 it('persists carts by context, applies discounts and rejects stale mutations and cumulative stock overflow',async()=>{
  const id=await product(100),pricing=new PricingService(db),cart=new CartService(db,pricing);
  const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'CUSTOMER',customerProfile:{create:{displayName:'Cart buyer'}}}});
  const s=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}});
  const actor={userId:u.id,role:u.role,phone:u.phone,sessionId:s.id},ctx={segment:'B2C',currency:'USD'};
  const dto={...ctx,saleUnit:'SAC',stockPerSale:20,tiers:[{minQuantity:1,unitAmount:'4000'},{minQuantity:3,unitAmount:'3800'}]};
  const [a,b,c,w]=await pricing.saveMany(id,farmerId,[dto,{...dto,stockPerSale:50,tiers:[{minQuantity:1,unitAmount:'9000'}]},{...dto,currency:'CDF'},{...dto,segment:'B2B'}]);
  expect(await cart.get(actor,ctx)).toMatchObject({id:null,revision:0,lineCount:0,canCheckout:false});
  const initial=await cart.setLine(actor,{...ctx,expectedRevision:0,priceId:a.id,quantity:3});
  expect(initial).toMatchObject({revision:1,subtotal:'11400',canCheckout:true,lineCount:1,groups:[{farmerId,indicativeSubtotal:'11400'}]});
  const other=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}}),actor2={...actor,sessionId:other.id};
  expect(await cart.get(actor2,ctx)).toMatchObject({revision:1,subtotal:'11400'});
  await expect(cart.setLine(actor2,{...ctx,expectedRevision:0,priceId:a.id,quantity:1})).rejects.toThrow('Panier modifié');
  await expect(cart.setLine(actor,{...ctx,expectedRevision:1,priceId:b.id,quantity:1})).rejects.toThrow('Stock cumulé');
  const smaller=await cart.setLine(actor,{...ctx,expectedRevision:1,priceId:a.id,quantity:2});
  expect(smaller.subtotal).toBe('8000');
  const multi=await cart.setLine(actor,{...ctx,expectedRevision:2,priceId:b.id,quantity:1});
  expect(multi).toMatchObject({revision:3,lineCount:2,subtotal:'17000'});
  expect(await db.$transaction(tx=>cart.quoteForCheckoutInTransaction(tx,actor,ctx,3))).toMatchObject({revision:3,quote:{totalAmount:'17000',stockRequirements:[{productId:id,stockQuantity:90}]}});
  expect((await svc.read(id)).reserved).toBe(0);
  await cart.setLine(actor,{...ctx,currency:'CDF',expectedRevision:0,priceId:c.id,quantity:1});
  expect(await cart.get(actor,ctx)).toMatchObject({revision:3,lineCount:2});
  expect(await cart.get(actor,{...ctx,currency:'CDF'})).toMatchObject({revision:1,lineCount:1});
  await expect(cart.setLine(actor,{...ctx,segment:'B2B',expectedRevision:0,priceId:w.id,quantity:1})).rejects.toThrow('Tarif professionnel');
  const next=await pricing.save(id,farmerId,{...dto,tiers:[{minQuantity:1,unitAmount:'4100'}]});
  const changed=await cart.get(actor,ctx);
  expect(changed).toMatchObject({revision:3,canCheckout:false,subtotal:null,indicativeSubtotal:'17200'});
  expect(changed.lines.find(l=>l.priceId===a.id)).toMatchObject({currentPriceId:next.id,issues:['PRICE_CHANGED'],accepted:{totalAmount:'8000'},current:{totalAmount:'8200'}});
  await expect(db.$transaction(tx=>cart.quoteForCheckoutInTransaction(tx,actor,ctx,3))).rejects.toThrow('Panier non validable');
  const accepted=await cart.setLine(actor,{...ctx,expectedRevision:3,priceId:next.id,quantity:2});
  expect(accepted).toMatchObject({revision:4,lineCount:2,subtotal:'17200',canCheckout:true});
  expect(accepted.lines.find(l=>l.priceId===next.id)?.id).toBe(initial.lines[0].id);
  await svc.adjust(id,farmerId,-20,'Stock adjusted',randomUUID());
  expect(await cart.get(actor,ctx)).toMatchObject({canCheckout:false,subtotal:null,lines:[{issues:['INSUFFICIENT_STOCK']},{issues:['INSUFFICIENT_STOCK']}]});
  await db.product.update({where:{id},data:{active:false,blocked:true}});
  expect((await cart.get(actor,ctx)).lines.every(l=>l.product===null&&l.issues.includes('PRODUCT_UNAVAILABLE'))).toBe(true);
  const cleared=await cart.remove(actor,{...ctx,expectedRevision:4});
  expect(cleared).toMatchObject({revision:5,lineCount:0,canCheckout:false});
  expect((await cart.get(actor,{...ctx,currency:'CDF'})).lineCount).toBe(1);
 },30000);
 it('isolates carts between customers and serializes simultaneous edits',async()=>{
  const id=await product(10),pricing=new PricingService(db),cart=new CartService(db,pricing),ctx={segment:'B2C',currency:'USD'};
  const price=await pricing.save(id,farmerId,{...ctx,saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'200'}]});
  async function buyer(){
   const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'CUSTOMER',customerProfile:{create:{displayName:'CI cart buyer'}}}});
   const s=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}});
   return {userId:u.id,role:u.role,phone:u.phone,sessionId:s.id};
  }
  const a=await buyer(),b=await buyer();
  const writes=await Promise.allSettled([cart.setLine(a,{...ctx,expectedRevision:0,priceId:price.id,quantity:1}),cart.setLine(a,{...ctx,expectedRevision:0,priceId:price.id,quantity:2})]);
  expect(writes.filter(w=>w.status==='fulfilled')).toHaveLength(1);
  const one=await cart.get(a,ctx);expect(one).toMatchObject({lineCount:1,revision:1});
  expect(await cart.get(b,ctx)).toMatchObject({lineCount:0,revision:0});
  await cart.remove(b,{...ctx,expectedRevision:0},one.lines[0].id);
  expect((await cart.get(a,ctx)).lineCount).toBe(1);
  await db.session.update({where:{id:a.sessionId},data:{revokedAt:new Date()}});
  await expect(cart.get(a,ctx)).rejects.toThrow();
 },20000);
 it('uses PostGIS WGS84 geography, longitude-first, and refuses invalid or incomplete pairs',async()=>{
  const [r]=await db.$queryRaw<{equator:number;coincident:number;invalid:boolean;missing:boolean;wrongType:boolean;overflow:boolean}[]>`
   SELECT round(ST_Distance(kitunga_geography(0,0),kitunga_geography(1,0),true))::integer AS equator,
   round(ST_Distance(kitunga_geography(15,-4),kitunga_geography(15,-4),true))::integer AS coincident,
   kitunga_geography(181,0) IS NULL AS invalid,
   kitunga_snapshot_geography('{"latitude":-4}'::jsonb) IS NULL AS missing,
   kitunga_snapshot_geography('{"latitude":"-4","longitude":15}'::jsonb) IS NULL AS "wrongType",
   kitunga_snapshot_geography('{"latitude":1e1000,"longitude":15}'::jsonb) IS NULL AS overflow`;
  expect(r).toEqual({equator:111319,coincident:0,invalid:true,missing:true,wrongType:true,overflow:true});
 });
 it('creates a multi-Farmer checkout atomically, preserves snapshots, deduplicates requests and releases holds',async()=>{
  const id=await product(100),pricing=new PricingService(db),cart=new CartService(db,pricing),expiry=new CheckoutExpiryService(db,svc),orders=new OrdersService(db,cart,new CustomersService(db),new PartnersService(db),svc,expiry);
  const farmer=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'test-only',role:'FARMER'}});
  await db.partnerProfile.create({data:{userId:farmer.id,role:'FARMER',firstName:'Second',lastName:'Farmer',farmName:'Second CI farm',pickupCity:'Kinshasa',commune:'Nsele',address:'Second CI address',latitude:-4.3,longitude:15.3}});
  await db.kycRequest.create({data:{userId:farmer.id,role:'FARMER',revision:1,policyVersion:2,status:'APPROVED',evidenceReference:randomUUID(),profileSnapshot:{},reviewedBy:'ci-admin',reviewedAt:new Date(),reviewReason:'Test fixture'}});
  const m=await db.media.create({data:{ownerId:farmer.id,purpose:'PRODUCT',bucket:'ci-only',key:'ci/'+randomUUID(),mime:'image/webp',size:100,sha256:'a'.repeat(64),status:'READY'}});
  const p=await db.product.create({data:{farmerId:farmer.id,categoryId,name:'Second CI product',description:'CI fixture',origin:'Kinshasa',unit:'KG',active:true,publishedAt:new Date(),images:{create:{mediaId:m.id,position:0}}}});
  await svc.adjust(p.id,farmer.id,30,'Initial stock',randomUUID());
  async function actor(role:string){
   const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role,...(role==='CUSTOMER'?{customerProfile:{create:{displayName:'Checkout buyer'}}}:{})}});
   const s=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}});
   return {userId:u.id,role:u.role,phone:u.phone,sessionId:s.id};
  }
  const buyer=await actor('CUSTOMER'),other=await actor('CUSTOMER'),ctx={segment:'B2C',currency:'USD'};
  const address=await db.customerAddress.create({data:{customerId:buyer.userId,label:'Maison',city:'Kinshasa',commune:'Nsele',neighborhood:'CI',street:'CI street',parcelNumber:'1',recipientName:'CI recipient',recipientPhone:'+243812345678',latitude:-4.3,longitude:15.4}});
  const dto={...ctx,saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'250'}]};
  const a=await pricing.save(id,farmerId,dto),b=await pricing.save(p.id,farmer.id,{...dto,tiers:[{minQuantity:1,unitAmount:'400'}]});
  await cart.setLine(buyer,{...ctx,expectedRevision:0,priceId:a.id,quantity:4});
  await cart.setLine(buyer,{...ctx,expectedRevision:1,priceId:b.id,quantity:5});
  const req={...ctx,expectedRevision:2,addressId:address.id,requestId:randomUUID()};
  const [x,y]=await Promise.all([orders.create(buyer,req),orders.create(buyer,req)]);
  expect(x.id).toBe(y.id);expect([x.replayed,y.replayed].sort()).toEqual([false,true]);
  expect(x).toMatchObject({status:'AWAITING_DELIVERY_QUOTE',subtotal:'3000',deliveryFee:null,totalAmount:null,paymentEnabled:false});
  expect(x.orders).toHaveLength(2);expect(x.orders.map(o=>o.farmerId).sort()).toEqual([farmerId,farmer.id].sort());
  expect((await svc.read(id)).reserved).toBe(4);expect((await svc.read(p.id)).reserved).toBe(5);
  expect((await cart.get(buyer,ctx))).toMatchObject({lineCount:0,revision:3});
  await expect(orders.create(buyer,{...req,addressId:randomUUID()})).rejects.toThrow('Référence de validation');
  const geo=new OrderGeographyService(db);
  await expect(new DeliveryService(db).quote(buyer,x.id)).rejects.toThrow('Coordonnées');
  expect(await db.deliveryQuote.count({where:{checkoutId:x.id}})).toBe(0);
  const buyerGeo=await geo.get(buyer,x.id,'CUSTOMER');expect(buyerGeo.coordinatesComplete).toBe(false);expect(buyerGeo.orders.every(o=>!('distanceMeters' in o))).toBe(true);
  await expect(geo.get(other,x.id,'CUSTOMER')).rejects.toThrow();
  const facts=await db.$transaction(tx=>geo.factsInTransaction(tx,x.id));
  expect(facts.find(o=>o.farmerId===farmerId)).toMatchObject({pickupReady:false,deliveryReady:true,distanceMeters:null});
  const leg=facts.find(o=>o.farmerId===farmer.id)!;expect(leg.distanceMeters).toBeGreaterThan(11000);expect(leg.distanceMeters).toBeLessThan(11200);
  const admin=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'ADMIN',superAdmin:true}});
  const adminSession=await db.session.create({data:{userId:admin.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:new Date()}});
  const adminActor={userId:admin.id,role:'ADMIN',phone:admin.phone,sessionId:adminSession.id};
  expect((await geo.get(adminActor,x.id,'ADMIN')).orders.find(o=>o.orderId===leg.orderId)).toMatchObject({distanceMeters:leg.distanceMeters});
  await expect(orders.detail(other,x.id,'CUSTOMER')).rejects.toThrow();
  await expect(orders.cancel(other,x.id)).rejects.toThrow();
  const farmerSession=await db.session.create({data:{userId:farmer.id,expiresAt:new Date(Date.now()+600000)}});
  const farmerActor={userId:farmer.id,role:'FARMER',phone:farmer.phone,sessionId:farmerSession.id};
  const ownOrder=x.orders.find(o=>o.farmerId===farmer.id)!;
  const prep=new PreparationService(db);
  const farmerView=await orders.farmerDetail(farmerActor,ownOrder.id);
  expect(farmerView.preparation).toMatchObject({status:'WAITING_PAYMENT',revision:0,preparationAllowed:false,assignmentAllowed:false});
  expect(await prep.history(farmerActor,ownOrder.id)).toMatchObject({status:'WAITING_PAYMENT',events:[]});
  const command={action:'START' as const,requestId:randomUUID(),expectedRevision:0};
  await expect(prep.change(farmerActor,ownOrder.id,command)).rejects.toThrow('Paiement confirmé');
  await expect(prep.change(farmerActor,x.orders.find(o=>o.farmerId===farmerId)!.id,command)).rejects.toThrow();
  await expect(prep.change(buyer,ownOrder.id,command)).rejects.toThrow();
  expect((await orders.farmerList(farmerActor,{page:1,limit:20,preparationStatus:'PENDING'})).total).toBe(0);
  expect((await orders.farmerList(farmerActor,{page:1,limit:20,preparationStatus:'WAITING_PAYMENT'})).items.map(o=>o.id)).toContain(ownOrder.id);
  expect(await prep.history(adminActor,ownOrder.id,true)).toMatchObject({status:'WAITING_PAYMENT'});
  await expect(db.orderPreparation.create({data:{orderId:ownOrder.id,status:'PREPARING',revision:1,startedAt:new Date()}})).rejects.toThrow();
  expect(await db.preparationEvent.count({where:{orderId:ownOrder.id}})).toBe(0);
  expect(farmerView).toMatchObject({preparationAllowed:false,subtotal:'2000'});expect(farmerView).not.toHaveProperty('deliverySnapshot');
  await expect(orders.farmerDetail(farmerActor,x.orders.find(o=>o.farmerId===farmerId)!.id)).rejects.toThrow();
  await db.customerAddress.update({where:{id:address.id},data:{recipientName:'Changed',latitude:-4.5,longitude:15.5}});
  await db.partnerProfile.update({where:{userId_role:{userId:farmer.id,role:'FARMER'}},data:{latitude:-4.6,longitude:15.6}});
  expect(await db.$transaction(tx=>geo.factsInTransaction(tx,x.id))).toEqual(facts);
  await db.product.update({where:{id},data:{name:'Changed'}});
  expect((await orders.detail(buyer,x.id,'CUSTOMER')).deliverySnapshot).toMatchObject({recipientName:'CI recipient'});
  expect((await orders.detail(buyer,x.id,'CUSTOMER')).orders.find(o=>o.farmerId===farmerId)?.lines[0].productSnapshot).toMatchObject({name:'CI product'});
  await orders.cancel(buyer,x.id);await orders.cancel(buyer,x.id);
  expect((await orders.detail(buyer,x.id,'CUSTOMER')).status).toBe('CANCELLED');expect((await svc.read(id)).reserved).toBe(0);expect((await svc.read(p.id)).reserved).toBe(0);
 },40000);
 it('does not create a checkout or consume the cart when stock or address validation fails',async()=>{
  const id=await product(10),pricing=new PricingService(db),cart=new CartService(db,pricing),orders=new OrdersService(db,cart,new CustomersService(db),new PartnersService(db),svc,new CheckoutExpiryService(db,svc));
  const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'CUSTOMER',customerProfile:{create:{displayName:'Checkout buyer'}}}});
  const s=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}}),i={userId:u.id,role:u.role,phone:u.phone,sessionId:s.id},ctx={segment:'B2C',currency:'USD'};
  const price=await pricing.save(id,farmerId,{...ctx,saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'100'}]});
  await cart.setLine(i,{...ctx,expectedRevision:0,priceId:price.id,quantity:8});
  const req={...ctx,expectedRevision:1,addressId:randomUUID(),requestId:randomUUID()};
  await expect(orders.create(i,req)).rejects.toThrow();expect(await db.checkout.count({where:{customerId:u.id}})).toBe(0);expect((await cart.get(i,ctx)).lineCount).toBe(1);
  await svc.adjust(id,farmerId,-5,'Stock reduced',randomUUID());
  await expect(orders.create(i,req)).rejects.toThrow('Panier non validable');expect((await svc.read(id)).reserved).toBe(0);
 },20000);
 it('versions delivery tariffs, checks zone coverage and freezes an exact checkout quote',async()=>{
  const id=await product(20),pricing=new PricingService(db),cart=new CartService(db,pricing),expiry=new CheckoutExpiryService(db,svc),orders=new OrdersService(db,cart,new CustomersService(db),new PartnersService(db),svc,expiry),delivery=new DeliveryService(db);
  await db.partnerProfile.update({where:{userId_role:{userId:farmerId,role:'FARMER'}},data:{latitude:-4.3,longitude:15.3}});
  const admin=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'ADMIN',superAdmin:true}});
  const session=await db.session.create({data:{userId:admin.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:new Date()}});
  const ai={userId:admin.id,role:'ADMIN',phone:admin.phone,sessionId:session.id};
  const zone={code:'CI_ZONE',name:'CI area',priority:10,active:true,ring:[[15,-4],[16,-4],[16,-5],[15,-5],[15,-4]]};
  await expect(delivery.saveZone(ai,{...zone,code:'CI_INVALID',ring:[[15,-4],[16,-5],[16,-4],[15,-5],[15,-4]]})).rejects.toThrow('Polygone');
  const z=await delivery.saveZone(ai,zone);
  const overlap=await delivery.saveZone(ai,{...zone,code:'CI_OVERLAP',priority:20});
  await expect(delivery.saveZone(ai,{...zone,expectedRevision:0},z.id)).rejects.toThrow('révision');
  const d={originZoneId:z.id,destinationZoneId:z.id,segment:'B2C',currency:'USD',fixedFee:'200',perKmFee:'50',minFee:'300',maxFee:'1000',maxDistanceMeters:30000};
  const rule=await delivery.saveTariff(ai,d);
  expect((await delivery.saveTariff(ai,d)).id).toBe(rule.id);
  const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'CUSTOMER',customerProfile:{create:{displayName:'Delivery buyer'}}}});
  const s=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}});
  const i={userId:u.id,role:u.role,phone:u.phone,sessionId:s.id};
  const address=await db.customerAddress.create({data:{customerId:u.id,label:'Maison',city:'Kinshasa',commune:'Nsele',neighborhood:'CI',street:'CI street',parcelNumber:'1',recipientName:'CI recipient',recipientPhone:'+243812345678',latitude:-4.3,longitude:15.4}});
  const ctx={segment:'B2C',currency:'USD'};
  const price=await pricing.save(id,farmerId,{...ctx,saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'250'}]});
  await cart.setLine(i,{...ctx,expectedRevision:0,priceId:price.id,quantity:4});
  const x=await orders.create(i,{...ctx,expectedRevision:1,addressId:address.id,requestId:randomUUID()});
  await delivery.saveZone(ai,{...zone,active:false,expectedRevision:1},z.id);
  await expect(delivery.quote(i,x.id)).rejects.toThrow('Tarif de livraison non configuré');
  expect((await orders.detail(i,x.id,'CUSTOMER')).deliveryFee).toBeNull();
  await delivery.saveZone(ai,{...zone,expectedRevision:2},z.id);
  const [q,q2]=await Promise.all([delivery.quote(i,x.id),delivery.quote(i,x.id)]);
  expect(q).toEqual(q2);expect(q).toMatchObject({status:'DELIVERY_QUOTED',paymentEnabled:false,method:'WGS84_GEODESIC'});
  expect(q).not.toHaveProperty('legs');
  const saved=await db.deliveryQuote.findUniqueOrThrow({where:{checkoutId:x.id}});
  const farmerSession=await db.session.create({data:{userId:farmerId,expiresAt:new Date(Date.now()+600000)}});
  const farmerUser=await db.user.findUniqueOrThrow({where:{id:farmerId}});
  const farmerActor={userId:farmerId,phone:farmerUser.phone,role:'FARMER',sessionId:farmerSession.id};
  const prep=new PreparationService(db),orderId=x.orders[0].id;
  await expect(prep.change(farmerActor,orderId,{action:'START',requestId:randomUUID(),expectedRevision:0})).rejects.toThrow('Paiement confirmé');
  await expect(prep.change(ai,orderId,{action:'RESUME',requestId:randomUUID(),expectedRevision:0,reason:'Reprise administrative'},true)).rejects.toThrow('Paiement confirmé');
  await expect(db.preparationEvent.create({data:{orderId,requestId:randomUUID(),actorId:farmerId,action:'START',previousStatus:'PENDING',nextStatus:'PREPARING',revision:1}})).rejects.toThrow();
  expect(await db.orderPreparation.count({where:{orderId}})).toBe(0);
  const rider=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',passwordHash:'ci-only',role:'RIDER',riderIdentity:{create:{firstName:'CI',lastName:'Rider',employeeCode:'CI-'+randomUUID(),provisionedBy:admin.id,activatedAt:new Date()}}}});
  const riderSession=await db.session.create({data:{userId:rider.id,expiresAt:new Date(Date.now()+600000)}});
  const ri={userId:rider.id,phone:rider.phone,role:'RIDER',sessionId:riderSession.id};
  await db.partnerProfile.create({data:{userId:rider.id,role:'RIDER',firstName:'CI',lastName:'Rider',commune:'Nsele',address:'CI address',latitude:-4.3,longitude:15.3,vehicleType:'MOTORCYCLE'}});
  await db.kycRequest.create({data:{userId:rider.id,role:'RIDER',revision:1,policyVersion:2,status:'APPROVED',evidenceReference:randomUUID(),profileSnapshot:{},reviewedBy:admin.id,reviewedAt:new Date(),reviewReason:'Test fixture'}});
  const now=new Date();
  await db.riderOperation.create({data:{userId:rider.id,zone:z.code,available:true,lastLatitude:-4.3,lastLongitude:15.3,locationObservedAt:now,locationReceivedAt:now}});
  const operations=new RiderOperationService(db),missions=new MissionsService(db,operations);
  expect(await db.$transaction(tx=>operations.assertAssignableInTransaction(tx,rider.id,z.code))).toMatchObject({riderId:rider.id,zone:z.code,profileRevision:1});
  await expect(db.$transaction(tx=>operations.assertAssignableInTransaction(tx,rider.id,'OTHER_ZONE'))).rejects.toThrow('non éligible');
  expect((await missions.ready(ai,{page:1,limit:20})).total).toBe(0);
  await expect(missions.candidates(ai,orderId,10000)).rejects.toThrow('Commande payée');
  await expect(missions.assign(ai,orderId,{riderId:rider.id,requestId:randomUUID()})).rejects.toThrow('Commande payée');
  await expect(db.riderMission.create({data:{reference:'CI-'+randomUUID(),orderId,riderId:rider.id,zoneCode:z.code,profileRevision:1,status:'ASSIGNED',revision:1,assignedBy:admin.id}})).rejects.toThrow();
  expect((await missions.list(ri,{page:1,limit:20})).total).toBe(0);
  await expect(missions.list(i,{page:1,limit:20})).rejects.toThrow();
  await expect(missions.detail(ri,randomUUID())).rejects.toThrow();
  await expect(missions.journey(ri,randomUUID(),{action:'START_PICKUP',expectedRevision:2,requestId:randomUUID()})).rejects.toThrow();
  await expect(missions.journey(i,randomUUID(),{action:'START_PICKUP',expectedRevision:2,requestId:randomUUID()})).rejects.toThrow();
  await expect(missions.farmerJourney(farmerActor,orderId,{missionId:randomUUID(),requestId:randomUUID(),expectedRevision:3})).rejects.toThrow();
  await expect(db.riderMission.create({data:{reference:'CI-'+randomUUID(),orderId,riderId:rider.id,zoneCode:z.code,profileRevision:1,status:'COLLECTED',revision:4,assignedBy:admin.id,acceptedAt:new Date()}})).rejects.toThrow();
  expect(await db.missionEvent.count({where:{mission:{orderId}}})).toBe(0);
  const cache={client:{get:async()=>null,set:async()=> 'OK'}} as unknown as RedisService;
  const tracking=new TrackingService(db,cache,new RoutingService(new GoogleRoutesService({} as Environment),{check:async()=>undefined} as unknown as AuthRateLimit));
  expect(await tracking.snapshot(i,orderId,'CUSTOMER',true)).toMatchObject({mission:null,location:null,locationStatus:'UNAVAILABLE',routing:null});
  await expect(tracking.snapshot(i,randomUUID(),'CUSTOMER')).rejects.toThrow();
  await expect(tracking.snapshot(ri,randomUUID(),'RIDER')).rejects.toThrow();
  await expect(tracking.history(i,randomUUID(),10)).rejects.toThrow();
  await expect(tracking.history(ai,randomUUID(),10)).rejects.toThrow();
  await expect(db.missionTrackingPoint.create({data:{missionId:randomUUID(),latitude:-4.3,longitude:15.3,observedAt:new Date(),receivedAt:new Date()}})).rejects.toThrow();
  expect(await db.missionTrackingPoint.count()).toBe(0);
  const limits={check:async()=>undefined} as unknown as AuthRateLimit;
  const confirmation=new DeliveryConfirmationService(db,{jwtSecret:'ci-only',pepper:'ci-only',sms:'mock'},limits);
  await expect(confirmation.status(i,orderId,'CUSTOMER')).rejects.toThrow();
  await expect(confirmation.request(i,orderId,{requestId:randomUUID()},'CUSTOMER')).rejects.toThrow();
  await expect(confirmation.verify(ri,randomUUID(),{requestId:randomUUID(),issueId:randomUUID(),expectedRevision:1,code:'0123'})).rejects.toThrow();
  await expect(confirmation.report(farmerActor,orderId,{requestId:randomUUID(),kind:'GOODS',reason:'Marchandise endommagée'},'FARMER')).rejects.toThrow();
  expect((await confirmation.list(ai,{page:1,limit:20})).total).toBe(0);
  await expect(confirmation.list(i,{page:1,limit:20})).rejects.toThrow();
  await expect(confirmation.resolve(ai,randomUUID(),'Correction administrative')).rejects.toThrow();
  expect(await db.deliveryOtpIssue.count()).toBe(0);
  expect(await db.deliveryProof.count()).toBe(0);
  expect(await db.missionIncident.count()).toBe(0);
  expect((await db.riderOperation.findUniqueOrThrow({where:{userId:rider.id}})).currentMissionId).toBeNull();
  await db.riderOperation.update({where:{userId:rider.id},data:{locationObservedAt:new Date(Date.now()-301000),locationReceivedAt:new Date(Date.now()-301000)}});
  await expect(db.$transaction(tx=>operations.assertAssignableInTransaction(tx,rider.id,z.code))).rejects.toThrow('non éligible');
  const [leg]=(saved.legs as unknown as {distanceMeters:number;tariffId:string;origin:{id:string};fee:string}[]);
  expect(leg.origin.id).toBe(z.id);expect(leg.origin.id).not.toBe(overlap.id);expect(leg.tariffId).toBe(rule.id);
  expect(saved.fee).toBe(200n+(50n*BigInt(leg.distanceMeters)+999n)/1000n);
  expect(saved.total).toBe(1000n+saved.fee);
  expect(await orders.detail(i,x.id,'CUSTOMER')).toMatchObject({status:'DELIVERY_QUOTED',deliveryFee:saved.fee.toString(),totalAmount:saved.total.toString(),paymentEnabled:false});
  const next=await delivery.saveTariff(ai,{...d,fixedFee:'700'});expect(next.id).not.toBe(rule.id);
  expect((await db.deliveryTariff.findUniqueOrThrow({where:{id:rule.id}})).current).toBe(false);
  expect(await delivery.quote(i,x.id)).toEqual(q);
  expect(await delivery.getQuote(ai,x.id,'ADMIN')).toHaveProperty('legs');
  await expect(db.deliveryQuote.update({where:{checkoutId:x.id},data:{fee:0n}})).rejects.toThrow();
  const commission=new CommissionService(db,new LedgerService(db));
  await expect(db.$transaction(tx=>commission.freezeForPaymentInTransaction(tx,x.id))).rejects.toThrow('Commission non configurée');
  const terms={segment:'B2C',currency:'USD',fixedFee:'10',rateBps:500};
  const rule1=await commission.save(ai,terms);
  expect((await commission.save(ai,terms)).id).toBe(rule1.id);
  const ledgerCount=await db.ledgerJournal.count();
  const [frozen,replay]=await Promise.all([db.$transaction(tx=>commission.freezeForPaymentInTransaction(tx,x.id)),db.$transaction(tx=>commission.freezeForPaymentInTransaction(tx,x.id))]);
  expect(frozen).toEqual(replay);
  expect(frozen).toHaveLength(1);expect(frozen[0]).toMatchObject({orderId,ruleId:rule1.id,gross:'1000',commission:'60',net:'940'});
  const rule2=await commission.save(ai,{...terms,rateBps:1000});expect(rule2.id).not.toBe(rule1.id);
  expect((await db.commissionRule.findUniqueOrThrow({where:{id:rule1.id}})).current).toBe(false);
  expect(await db.$transaction(tx=>commission.freezeForPaymentInTransaction(tx,x.id))).toEqual(frozen);
  expect((await commission.order(farmerActor,orderId)).commission).toMatchObject({net:'940'});
  await expect(commission.order(i,orderId)).rejects.toThrow();
  await expect(db.orderCommission.update({where:{orderId},data:{net:999n}})).rejects.toThrow();
  await expect(db.commissionRule.update({where:{id:rule2.id},data:{rateBps:1}})).rejects.toThrow();
  await expect(commission.save(farmerActor,terms)).rejects.toThrow();
  await commission.retire(ai,rule2.id);
  expect(await db.ledgerJournal.count()).toBe(ledgerCount);
  await orders.cancel(i,x.id);expect((await svc.read(id)).reserved).toBe(0);
  await expect(db.$transaction(tx=>commission.freezeForPaymentInTransaction(tx,x.id))).rejects.toThrow('non payable');
  expect(await delivery.getQuote(i,x.id,'CUSTOMER')).toMatchObject({status:'CANCELLED',fee:saved.fee.toString()});
 },40000);
 it('posts balanced ledger journals exactly once, reverses, and protects immutable accounting totals',async()=>{
  const ledger=new LedgerService(db),checkout=await db.checkout.findFirstOrThrow({where:{currency:'USD'}});
  const [asset,escrow,farmer,cdf]=await db.$transaction(async tx=>[
   await ledger.accountInTransaction(tx,'PSP_CLEARING','USD'),
   await ledger.accountInTransaction(tx,'CUSTOMER_ESCROW','USD',checkout.id),
   await ledger.accountInTransaction(tx,'FARMER_AVAILABLE','USD',farmerId),
   await ledger.accountInTransaction(tx,'PSP_CLEARING','CDF')
  ]);
  expect((await db.$transaction(tx=>ledger.accountInTransaction(tx,'PSP_CLEARING','USD'))).id).toBe(asset.id);
  await expect(db.$transaction(tx=>ledger.accountInTransaction(tx,'CUSTOMER_ESCROW','CDF',checkout.id))).rejects.toThrow('Devise');
  const capture:JournalInput={currency:'USD',sourceType:'PAYMENT_CAPTURE',sourceId:randomUUID(),memo:'Synthetic CI capture only',entries:[{accountId:asset.id,side:'DEBIT',amount:1000n},{accountId:escrow.id,side:'CREDIT',amount:1000n}]};
  const [a,b]=await Promise.all([db.$transaction(tx=>ledger.postInTransaction(tx,capture)),db.$transaction(tx=>ledger.postInTransaction(tx,{...capture,entries:[...capture.entries].reverse()}))]);
  expect(a.id).toBe(b.id);expect([a.replayed,b.replayed].sort()).toEqual([false,true]);
  expect(a.state).toBe('POSTED');expect(a.entries.map(e=>e.amount)).toEqual(['1000','1000']);
  await expect(db.$transaction(tx=>ledger.postInTransaction(tx,{...capture,memo:'Changed source content'}))).rejects.toThrow('Référence');
  await expect(db.$transaction(tx=>ledger.postInTransaction(tx,{...capture,sourceId:randomUUID(),entries:[{...capture.entries[0],accountId:cdf.id},capture.entries[1]]}))).rejects.toThrow('devise');
  await expect(db.ledgerEntry.update({where:{id:a.entries[0].id},data:{amount:1n}})).rejects.toThrow();
  await expect(db.ledgerJournal.update({where:{id:a.id},data:{memo:'Altered journal'}})).rejects.toThrow();
  await expect(db.ledgerEntry.create({data:{journalId:a.id,accountId:farmer.id,side:'CREDIT',amount:1n}})).rejects.toThrow();
  await expect(db.ledgerAccount.update({where:{id:asset.id},data:{debitTotal:99999}})).rejects.toThrow();
  const release=(key:string):JournalInput=>({currency:'USD',sourceType:'ESCROW_RELEASE',sourceId:key,memo:'Synthetic CI escrow release',entries:[{accountId:escrow.id,side:'DEBIT',amount:700n},{accountId:farmer.id,side:'CREDIT',amount:700n}]});
  const outcomes=await Promise.allSettled([db.$transaction(tx=>ledger.postInTransaction(tx,release(randomUUID()))),db.$transaction(tx=>ledger.postInTransaction(tx,release(randomUUID())))]);
  expect(outcomes.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  const winner=outcomes.find(x=>x.status==='fulfilled');if(!winner||winner.status!=='fulfilled')throw new Error('Missing successful release');
  expect((await db.ledgerAccount.findUniqueOrThrow({where:{id:escrow.id}})).debitTotal.toFixed(0)).toBe('700');
  await expect(db.$transaction(tx=>ledger.reverseInTransaction(tx,a.id,'Reverse capture before release reversed'))).rejects.toThrow('Solde');
  const rev=await db.$transaction(tx=>ledger.reverseInTransaction(tx,winner.value.id,'Reverse CI escrow release'));
  expect(rev.reversalOfId).toBe(winner.value.id);
  expect((await db.$transaction(tx=>ledger.reverseInTransaction(tx,winner.value.id,'Reverse CI escrow release'))).replayed).toBe(true);
  await db.$transaction(tx=>ledger.reverseInTransaction(tx,a.id,'Reverse CI capture'));
  const balances=await db.ledgerAccount.findMany({where:{id:{in:[asset.id,escrow.id,farmer.id]}}});
  expect(balances.every(x=>x.debitTotal.equals(x.creditTotal))).toBe(true);
  const admin=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'ADMIN',superAdmin:true}});
  const s=await db.session.create({data:{userId:admin.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:new Date()}});
  const ai={userId:admin.id,role:'ADMIN',phone:admin.phone,sessionId:s.id};
  const trial=await ledger.trialBalance(ai);expect(trial.currencies.every(x=>x.balanced&&x.difference==='0')).toBe(true);
  expect(await ledger.detail(ai,a.id)).toHaveProperty('reversedBy');
  await expect(ledger.detail({...ai,role:'CUSTOMER'},a.id)).rejects.toThrow();
  const wallet=new WalletService(db),farmerUser=await db.user.findUniqueOrThrow({where:{id:farmerId}});
  const fs=await db.session.create({data:{userId:farmerId,expiresAt:new Date(Date.now()+600000)}});
  const fi={userId:farmerId,role:'FARMER',phone:farmerUser.phone,sessionId:fs.id};
  expect((await wallet.balances(fi,farmerId,{})).currencies).toEqual(['USD','CDF'].map(currency=>({currency,available:'0',escrow:'0',withdrawalPending:'0',disputed:'0',total:'0'})));
  const funded=await db.$transaction(async tx=>{
   const pending=await ledger.accountInTransaction(tx,'FARMER_ESCROW','CDF',farmerId);
   return ledger.postInTransaction(tx,{currency:'CDF',sourceType:'PAYMENT_CAPTURE',sourceId:randomUUID(),memo:'Synthetic CI allocation only',entries:[{accountId:cdf.id,side:'DEBIT',amount:1500n},{accountId:pending.id,side:'CREDIT',amount:1500n}]});
  });
  expect((await wallet.balances(fi,farmerId,{currency:'CDF'})).currencies).toEqual([{currency:'CDF',available:'0',escrow:'1500',withdrawalPending:'0',disputed:'0',total:'1500'}]);
  const history=await wallet.history(fi,farmerId,{page:1,limit:20,currency:'CDF'});
  expect(history.total).toBe(1);expect(history.items[0]).toMatchObject({account:'FARMER_ESCROW',direction:'IN',amount:'1500',reference:funded.reference});
  expect(history.items[0]).not.toHaveProperty('sourceId');
  expect((await wallet.balances(ai,farmerId,{currency:'CDF'},true)).currencies[0].escrow).toBe('1500');
  await expect(wallet.balances(fi,randomUUID(),{})).rejects.toThrow();
  await expect(wallet.balances({...fi,role:'CUSTOMER'},farmerId,{})).rejects.toThrow();
  await db.$transaction(tx=>ledger.reverseInTransaction(tx,funded.id,'Reverse CI allocation'));
  expect((await wallet.balances(fi,farmerId,{currency:'CDF'})).currencies[0].total).toBe('0');
 },40000);
 it('enforces balance, draft sealing and currency in PostgreSQL without service validation',async()=>{
  const ledger=new LedgerService(db);
  const [cash,revenue,cdf]=await db.$transaction(async tx=>[
   await ledger.accountInTransaction(tx,'BANK_CASH','USD'),
   await ledger.accountInTransaction(tx,'DELIVERY_REVENUE','USD'),
   await ledger.accountInTransaction(tx,'BANK_CASH','CDF')
  ]);
  const createDraft=async(tx:Prisma.TransactionClient)=>tx.ledgerJournal.create({data:{reference:'CI-'+randomUUID(),currency:'USD',sourceType:'PSP_SETTLEMENT',sourceId:randomUUID(),payloadHash:'a'.repeat(64),memo:'Synthetic invalid CI journal'}});
  // Direct writes through Prisma deliberately bypass the LedgerService.
  await expect(db.$transaction(async tx=>{await createDraft(tx);})).rejects.toThrow();
  await expect(db.$transaction(async tx=>{
   const j=await createDraft(tx);
   await tx.ledgerEntry.createMany({data:[{journalId:j.id,accountId:cash.id,side:'DEBIT',amount:100n},{journalId:j.id,accountId:revenue.id,side:'CREDIT',amount:99n}]});
   await tx.ledgerJournal.update({where:{id:j.id},data:{state:'POSTED',postedAt:new Date()}});
  })).rejects.toThrow();
  await expect(db.$transaction(async tx=>{
   const j=await createDraft(tx);
   await tx.ledgerEntry.create({data:{journalId:j.id,accountId:cdf.id,side:'DEBIT',amount:100n}});
  })).rejects.toThrow();
  await expect(db.$transaction(async tx=>{
   const j=await createDraft(tx);
   await tx.ledgerEntry.createMany({data:[{journalId:j.id,accountId:cash.id,side:'CREDIT',amount:1n},{journalId:j.id,accountId:revenue.id,side:'DEBIT',amount:1n}]});
   await tx.ledgerJournal.update({where:{id:j.id},data:{state:'POSTED',postedAt:new Date()}});
  })).rejects.toThrow();
  expect(await db.ledgerJournal.count({where:{state:'DRAFT'}})).toBe(0);
  const unchanged=await db.ledgerAccount.findUniqueOrThrow({where:{id:cash.id}});
  expect(unchanged.creditTotal.toFixed(0)).toBe('0');expect(unchanged.debitTotal.toFixed(0)).toBe('0');
 },20000);
 it('verifies synthetic PSP status, deduplicates capture and preserves late payments for review',async()=>{
  const ledger=new LedgerService(db),commission=new CommissionService(db,ledger);
  const pricing=new PricingService(db),cart=new CartService(db,pricing),expiry=new CheckoutExpiryService(db,svc);
  const orders=new OrdersService(db,cart,new CustomersService(db),new PartnersService(db),svc,expiry),delivery=new DeliveryService(db);
  const admin=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'ADMIN',superAdmin:true}});
  const as=await db.session.create({data:{userId:admin.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:new Date()}});
  const ai={userId:admin.id,role:'ADMIN',phone:admin.phone,sessionId:as.id};
  await commission.save(ai,{segment:'B2C',currency:'USD',fixedFee:'10',rateBps:500});
  const z=await db.deliveryZone.findUniqueOrThrow({where:{code:'CI_ZONE'}});
  await delivery.saveTariff(ai,{originZoneId:z.id,destinationZoneId:z.id,segment:'B2C',currency:'USD',fixedFee:'300',perKmFee:'0',minFee:'300',maxFee:null,maxDistanceMeters:30000});
  const id=await product(20),ctx={segment:'B2C',currency:'USD'};
  const price=await pricing.save(id,farmerId,{...ctx,saleUnit:'KG',stockPerSale:1,tiers:[{minQuantity:1,unitAmount:'250'}]});
  async function checkout(){
   const u=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'CUSTOMER',customerProfile:{create:{displayName:'Payment test buyer'}}}});
   const s=await db.session.create({data:{userId:u.id,expiresAt:new Date(Date.now()+600000)}});
   const i={userId:u.id,role:u.role,phone:u.phone,sessionId:s.id};
   const address=await db.customerAddress.create({data:{customerId:u.id,label:'Maison',city:'Kinshasa',commune:'Nsele',neighborhood:'CI',street:'CI street',parcelNumber:'1',recipientName:'CI recipient',recipientPhone:'+243812345678',latitude:-4.3,longitude:15.4}});
   await cart.setLine(i,{...ctx,expectedRevision:0,priceId:price.id,quantity:4});
   const x=await orders.create(i,{...ctx,expectedRevision:1,addressId:address.id,requestId:randomUUID()});
   await delivery.quote(i,x.id);
   return {i,x,d:{requestId:randomUUID(),operatorCode:'MPESA',payerPhone:u.phone,currency:'USD',expectedAmount:'1300'}};
  }
  const secret='ci-webhook-secret-'.repeat(3);
  class TestProvider extends ConfiguredPaymentProvider{
   starts=0;
   outcomes=new Map<string,ProviderResult>();
   override async start(input:PaymentRequest){this.starts++;return super.start(input);}
   override async check(paymentId:string,ref:string|null){return this.outcomes.get(paymentId)??super.check(paymentId,ref);}
  }
  const provider=new TestProvider({nodeEnv:'test',paymentProvider:'mock',paymentWebhookSecret:secret} as Environment);
  const rate={check:async()=>undefined} as unknown as AuthRateLimit;
  const payments=new PaymentService(db,ledger,commission,svc,provider,{jwtSecret:'ci-only',pepper:'ci-only',sms:'mock'},rate);
  const a=await checkout();
  await expect(payments.start(a.i,a.x.id,{...a.d,expectedAmount:'1299'})).rejects.toThrow();
  expect(await db.paymentIntent.count({where:{checkoutId:a.x.id}})).toBe(0);
  const [p,replay]=await Promise.all([payments.start(a.i,a.x.id,a.d),payments.start(a.i,a.x.id,a.d)]);
  expect(p.id).toBe(replay.id);expect(provider.starts).toBe(1);expect([p.replayed,replay.replayed].sort()).toEqual([false,true]);
  const pending=await payments.get(a.i,a.x.id);expect(pending.state).toBe('PENDING');expect(pending).not.toHaveProperty('payerHash');
  await expect(payments.start(a.i,a.x.id,{...a.d,requestId:randomUUID()})).rejects.toThrow('déjà initié');
  await expect(db.paymentIntent.update({where:{id:p.id},data:{state:'CAPTURED',capturedAt:new Date()}})).rejects.toThrow();
  const success:ProviderResult={state:'SUCCESS',paymentId:p.id,providerReference:'mock-'+p.id,currency:'USD',amount:'1300'};
  provider.outcomes.set(p.id,{...success,amount:'1299'});
  expect((await payments.refresh(a.i,a.x.id)).state).toBe('UNKNOWN');
  expect(await db.ledgerJournal.count({where:{sourceType:'PAYMENT_CAPTURE',sourceId:p.id}})).toBe(0);
  expect(await svc.read(id)).toMatchObject({physical:20,reserved:4});
  provider.outcomes.set(p.id,success);
  const e={eventId:randomUUID(),paymentId:p.id,timestamp:Math.floor(Date.now()/1000)},signature=webhookSignature(secret,'mock',e);
  await expect(payments.webhook('mock',e,'a'.repeat(64))).rejects.toThrow();
  const events=await Promise.all([payments.webhook('mock',e,signature),payments.webhook('mock',e,signature)]);
  expect(events.map(v=>v.replayed).sort()).toEqual([false,true]);
  expect((await payments.get(a.i,a.x.id)).state).toBe('CAPTURED');
  expect((await db.checkout.findUniqueOrThrow({where:{id:a.x.id}})).status).toBe('PAID_ESCROW');
  expect(await svc.read(id)).toMatchObject({physical:16,reserved:0});
  expect(await db.ledgerJournal.count({where:{sourceType:'PAYMENT_CAPTURE',sourceId:p.id}})).toBe(1);
  expect((await payments.refresh(a.i,a.x.id)).state).toBe('CAPTURED');
  expect(await svc.read(id)).toMatchObject({physical:16,reserved:0});
  const b=await checkout(),late=await payments.start(b.i,b.x.id,b.d);
  await expect(payments.get(b.i,a.x.id)).rejects.toThrow();
  await orders.cancel(b.i,b.x.id);
  provider.outcomes.set(late.id,{...success,paymentId:late.id,providerReference:'mock-'+late.id});
  expect((await payments.refresh(b.i,b.x.id)).state).toBe('CAPTURED_REVIEW');
  expect((await db.checkout.findUniqueOrThrow({where:{id:b.x.id}})).status).toBe('CANCELLED');
  expect(await svc.read(id)).toMatchObject({physical:16,reserved:0});
  const saved=await db.paymentIntent.findUniqueOrThrow({where:{id:late.id}});
  expect(saved.journalId).not.toBeNull();
  expect((await ledger.trialBalance(ai)).currencies.every(v=>v.balanced)).toBe(true);
  expect((await payments.history(ai,p.id,{page:1,limit:20})).items.map(v=>v.disposition)).toEqual(expect.arrayContaining(['MISMATCH','CAPTURED','ALREADY_CAPTURED']));
  expect(await db.checkout.count({where:{status:'PAID_ESCROW'}})).toBe(1);
  const escrow=new EscrowService(db,ledger),orderId=a.x.orders[0].id;
  expect((await escrow.order(a.i,orderId,'CUSTOMER')).escrow).toMatchObject({state:'HELD',gross:'1000',deliveryFee:'300'});
  expect((await escrow.order(a.i,orderId,'CUSTOMER')).escrow).not.toHaveProperty('net');
  await expect(escrow.order(b.i,orderId,'CUSTOMER')).rejects.toThrow();
  expect(await escrow.recover(ai,a.x.id)).toMatchObject({replayed:true});
  await expect(escrow.recover(ai,b.x.id)).rejects.toThrow();
  const allocation=await db.orderEscrow.findUniqueOrThrow({where:{orderId}});
  expect(allocation).toMatchObject({state:'HELD',net:940n,commission:60n,deliveryFee:300n});
  await expect(db.orderEscrow.update({where:{orderId},data:{net:1n}})).rejects.toThrow();
  await expect(db.$transaction(tx=>ledger.reverseInTransaction(tx,allocation.allocationJournalId!,'Prohibited reversal'))).rejects.toThrow();
  const farmer=await db.user.findUniqueOrThrow({where:{id:farmerId}});
  const fs=await db.session.create({data:{userId:farmerId,expiresAt:new Date(Date.now()+600000)}});
  const fi={userId:farmerId,role:'FARMER',phone:farmer.phone,sessionId:fs.id};
  const wallet=new WalletService(db);
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0]).toMatchObject({escrow:'940',available:'0'});
  const prep=new PreparationService(db),ops=new RiderOperationService(db),missions=new MissionsService(db,ops);
  const rider=await db.user.findFirstOrThrow({where:{role:'RIDER',riderIdentity:{isNot:null}}});
  const rs=await db.session.create({data:{userId:rider.id,expiresAt:new Date(Date.now()+600000)}});
  const ri={userId:rider.id,role:'RIDER',phone:rider.phone,sessionId:rs.id};
  const at=(longitude:number)=>({lastLatitude:-4.3,lastLongitude:longitude,lastAccuracy:10,locationObservedAt:new Date(),locationReceivedAt:new Date()});
  // CI-only location fixture, not an endpoint or bypass in production.
  await db.riderOperation.update({where:{userId:rider.id},data:{...at(15.3),available:true,zone:z.code}});
  async function journey(oid:string, duringDelivery?:(missionId:string)=>Promise<void>){
   await prep.change(fi,oid,{action:'START',requestId:randomUUID(),expectedRevision:0});
   await prep.change(fi,oid,{action:'READY',requestId:randomUUID(),expectedRevision:1});
   const m=await missions.assign(ai,oid,{riderId:rider.id,requestId:randomUUID()});
   await missions.decision(ri,m.id,{action:'ACCEPT',requestId:randomUUID(),expectedRevision:1});
   for(const [action,revision] of [['START_PICKUP',2],['ARRIVE_PICKUP',3],['ACK_PICKUP',4]] as const)await missions.journey(ri,m.id,{action,requestId:randomUUID(),expectedRevision:revision});
   await missions.farmerJourney(fi,oid,{missionId:m.id,requestId:randomUUID(),expectedRevision:5});
   await missions.journey(ri,m.id,{action:'START_DELIVERY',requestId:randomUUID(),expectedRevision:6});
   await duringDelivery?.(m.id);
   await db.riderOperation.update({where:{userId:rider.id},data:at(15.4)});
   await missions.journey(ri,m.id,{action:'ARRIVE_DELIVERY',requestId:randomUUID(),expectedRevision:7});
   return m.id;
  }
  const riderPay = new RiderPayService(db, ledger);
  await riderPay.save(ai, 'USD', '125');
  const missionId=await journey(orderId,async mid=>{
   const leg=await db.missionEvent.findUniqueOrThrow({where:{missionId_revision:{missionId:mid,revision:7}}});
   const departure=leg.createdAt.getTime();
   let delayClock=new Date(departure+59_999);
   const delayRows=()=>db.adminAlert.findMany({where:{source:'DELIVERY_DELAY',missionId:mid}});
   const delaySweep=new MissionDelaySweep(db,{delivery:1},()=>delayClock);
   await delaySweep.sweep();expect(await delayRows()).toHaveLength(0);
   delayClock=new Date(departure+60_000);
   await new MissionDelaySweep(db,{},()=>delayClock).sweep();expect(await delayRows()).toHaveLength(0);
   await Promise.all([delaySweep.sweep(),delaySweep.sweep()]);
   const [delay]=await delayRows();
   expect(delay).toMatchObject({status:'OPEN',sourceId:leg.id,deadlineAt:delayClock});
   await new AlertsService(db).acknowledge(ai,delay.id);
   await new MissionDelaySweep(db,{delivery:60},()=>delayClock).sweep();
   expect(await delayRows()).toHaveLength(1);
   expect((await delayRows())[0]).toMatchObject({status:'ACKNOWLEDGED',deadlineAt:delayClock});
   const start=leg.createdAt.getTime()+1000;
   let clock=new Date(start+301_000);
   const stationary=new GpsStationarySweep(db,()=>clock);
   const episodes=()=>db.adminAlert.findMany({where:{source:'GPS_STATIONARY',missionId:mid},orderBy:{createdAt:'asc'}});
   const sample=(seconds:number,latitude=-4.3,accuracy=10)=>({
    missionId:mid,latitude,longitude:15.3,accuracy,
    observedAt:new Date(start+seconds*1000),receivedAt:new Date(start+seconds*1000),
   });
   await db.missionTrackingPoint.deleteMany({where:{missionId:mid}});
   // Samples from before the current leg do not establish a stop in this leg.
   await db.missionTrackingPoint.createMany({data:[sample(-200),sample(-100),sample(0),sample(100)]});
   clock=new Date(start+101_000);
   await stationary.sweep();expect(await episodes()).toHaveLength(0);
   await db.missionTrackingPoint.deleteMany({where:{missionId:mid}});
   clock=new Date(start+301_000);
   // A gap longer than two minutes or poor precision cannot confirm immobility.
   await db.missionTrackingPoint.createMany({data:[sample(0),sample(10),sample(200),sample(300)]});
   await stationary.sweep();expect(await episodes()).toHaveLength(0);
   await db.missionTrackingPoint.deleteMany({where:{missionId:mid}});
   await db.missionTrackingPoint.createMany({data:[sample(0),sample(100),sample(200,-4.3,26),sample(300)]});
   await stationary.sweep();expect(await episodes()).toHaveLength(0);
   await db.missionTrackingPoint.deleteMany({where:{missionId:mid}});
   await db.missionTrackingPoint.createMany({data:[sample(0),sample(100),sample(200),sample(300)]});
   await Promise.all([stationary.sweep(),stationary.sweep()]);
   const [first]=await episodes();
   expect(first).toMatchObject({status:'OPEN',missionId:mid,priority:2});
   expect(await episodes()).toHaveLength(1);
   await new AlertsService(db).acknowledge(ai,first.id);
   await stationary.sweep();expect(await episodes()).toHaveLength(1);
   clock=new Date(start+321_000);
   await db.missionTrackingPoint.create({data:sample(320,-4.302)});
   await stationary.sweep();expect((await episodes())[0].status).toBe('CLOSED');
   // Repeated stationary samples produce a new episode, not a reopened one.
   clock=new Date(start+621_000);
   await db.missionTrackingPoint.createMany({data:[sample(420,-4.302),sample(520,-4.302),sample(620,-4.302)]});
   await stationary.sweep();expect((await episodes()).map(a=>a.status)).toEqual(['CLOSED','OPEN']);
   // Simulated future samples exist only in this disposable test database.
   await db.missionTrackingPoint.deleteMany({where:{missionId:mid}});
  });
  await new MissionDelaySweep(db,{}).sweep();
  expect(await db.adminAlert.findFirst({where:{missionId,source:'DELIVERY_DELAY'}})).toMatchObject({status:'CLOSED'});
  // Close the synthetic episode after its synthetic creation timestamp, now outside a moving leg.
  const lastStationary=await db.adminAlert.findFirstOrThrow({where:{source:'GPS_STATIONARY',missionId,status:'OPEN'}});
  await new GpsStationarySweep(db,()=>new Date(lastStationary.createdAt.getTime()+1000)).sweep();
  expect(await db.adminAlert.count({where:{source:'GPS_STATIONARY',missionId,status:{in:['OPEN','ACKNOWLEDGED']}}})).toBe(0);
  // Real SQL lifecycle on a disposable, paid and eligible mission.
  const gpsSweep=new GpsSignalSweep(db),gpsAlertService=new AlertsService(db);
  const gpsAlerts=()=>db.adminAlert.findMany({where:{source:'GPS_SIGNAL',missionId},orderBy:{createdAt:'asc'}});
  // The rider-operation trigger records a fresh point during journey().
  // Remove only disposable test samples to simulate an actual loss of signal.
  expect(await db.missionTrackingPoint.count({where:{missionId}})).toBeGreaterThan(0);
  await db.missionTrackingPoint.deleteMany({where:{missionId}});
  await gpsSweep.sweep();
  expect(await db.gpsSignalWatch.findUnique({where:{missionId}})).not.toBeNull();
  expect(await gpsAlerts()).toHaveLength(0);
  const ageWatch=()=>db.gpsSignalWatch.update({where:{missionId},data:{
    firstSeenAt:new Date(Date.now()-125_000),lastSeenAt:new Date(Date.now()-60_000),
  }});
  await ageWatch();
  await Promise.all([gpsSweep.sweep(),gpsSweep.sweep()]);
  const [firstGpsAlert]=await gpsAlerts();
  expect(firstGpsAlert).toMatchObject({status:'OPEN',priority:2,missionId});
  expect(await gpsAlerts()).toHaveLength(1);
  const acknowledged=await gpsAlertService.acknowledge(ai,firstGpsAlert.id);
  expect(acknowledged.status).toBe('ACKNOWLEDGED');
  await gpsSweep.sweep();
  expect(await gpsAlerts()).toHaveLength(1);
  // Restore a fresh valid sample, then simulate loss by aging the observation.
  const freshTime=new Date();
  const gpsPoint=await db.missionTrackingPoint.create({data:{
    missionId,latitude:-4.3,longitude:15.4,accuracy:10,observedAt:freshTime,receivedAt:freshTime,
  }});
  await gpsSweep.sweep();
  expect((await gpsAlerts())[0]).toMatchObject({status:'CLOSED',acknowledgedBy:ai.userId});
  expect(await db.gpsSignalWatch.findUnique({where:{missionId}})).toBeNull();
  // Age the watch between two scans rather than waiting two minutes.
  await db.missionTrackingPoint.delete({where:{id:gpsPoint.id}});
  await gpsSweep.sweep();
  await ageWatch();
  await gpsSweep.sweep();
  expect((await gpsAlerts()).map(a=>a.status).sort()).toEqual(['CLOSED','OPEN']);
  expect(new Set((await gpsAlerts()).map(a=>a.sourceId)).size).toBe(2);

  await expect(db.$transaction(tx=>escrow.releaseInTransaction(tx,missionId))).rejects.toThrow();
  const confirmation=new DeliveryConfirmationService(db,{jwtSecret:'ci-only',pepper:'ci-only',sms:'mock'},rate,escrow);
  // SMS delivery simulated by the mock; the known code is set only in this
  // disposable DB test by creating the issuance through its guarded states.
  async function issue(mid:string){
   const issueId=randomUUID();
   await db.deliveryOtpIssue.create({data:{id:issueId,missionId:mid,actorId:rider.id,requestId:randomUUID(),state:'SENDING',otpHash:digest('ci-only',otpScope(mid,issueId),'0123'),expiresAt:new Date(Date.now()+300000)}});
   await db.deliveryOtpIssue.update({where:{id:issueId},data:{state:'SENT',sentAt:new Date()}});
   return issueId;
  }
  const issueId=await issue(missionId),command={requestId:randomUUID(),issueId,expectedRevision:8,code:'0123'};
  const verified=await Promise.all([confirmation.verify(ri,missionId,command),confirmation.verify(ri,missionId,command)]);
  expect(verified.every(v=>v.verified)).toBe(true);
  await gpsSweep.sweep();
  expect((await gpsAlerts()).every(a=>a.status==='CLOSED')).toBe(true);
  expect(verified.map(v=>v.replayed).sort()).toEqual([false,true]);
  expect((await db.checkout.findUniqueOrThrow({where:{id:a.x.id}})).status).toBe('COMPLETED');
  const inbox = new NotificationsService(db);
  const feed = await inbox.list(a.i.userId, { limit: 20 });
  expect(feed.items.map(n => n.kind).sort()).toEqual([
    'DELIVERY_STARTED', 'ORDER_DELIVERED', 'ORDER_READY', 'PAYMENT_CONFIRMED',
  ]);
  expect(await db.notification.count({ where: { recipientId: farmerId, resourceId: orderId, kind: 'ORDER_RECEIVED' } })).toBe(1);
  expect(await db.notification.count({ where: { recipientId: rider.id, resourceId: missionId, kind: 'MISSION_ASSIGNED' } })).toBe(1);
  expect(await db.notification.count({ where: { resourceId: b.x.id, kind: 'PAYMENT_CONFIRMED' } })).toBe(0);
  expect(await inbox.count(a.i.userId)).toEqual({ unread: 4 });
  const firstPage = await inbox.list(a.i.userId, { limit: 2, filter: 'unread' });
  const cursor = firstPage.nextCursor!;
  await expect(inbox.read(b.i.userId, cursor)).rejects.toThrow();
  await expect(inbox.list(b.i.userId, { before: cursor, limit: 2 })).rejects.toThrow();
  const seen = await inbox.read(a.i.userId, cursor);
  expect(seen.readAt).toBeInstanceOf(Date);
  expect(await inbox.read(a.i.userId, cursor)).toEqual(seen);
  const rest = await inbox.list(a.i.userId, { limit: 2, before: cursor, filter: 'unread' });
  expect([...firstPage.items, ...rest.items]).toEqual(feed.items);
  expect(rest.nextCursor).toBeNull();
  expect(await inbox.readAll(a.i.userId)).toEqual({ updated: 3 });
  expect(await inbox.readAll(a.i.userId)).toEqual({ updated: 0 });
  expect(await inbox.count(a.i.userId)).toEqual({ unread: 0 });

  const helpdesk = new SupportService(db);
  const ticket = await helpdesk.open(a.i, { category: 'OTHER', subject: 'Demande', body: 'Question privée' });
  expect(await inbox.count(a.i.userId)).toEqual({ unread: 0 });
  await helpdesk.append(ai, ticket.id, { version: 1, action: 'REPLY', body: 'Réponse privée' });
  await helpdesk.append(ai, ticket.id, { version: 2, action: 'RESOLVE', body: 'Résolution privée' });
  const replies = await inbox.list(a.i.userId, { limit: 5, filter: 'unread' });
  expect(replies.items.map(n => n.kind).sort()).toEqual(['SUPPORT_REPLY','SUPPORT_RESOLVED']);
  expect(replies.items.every(n => n.resourceId === ticket.id)).toBe(true);
  expect(JSON.stringify(replies)).not.toContain('privée');

  expect((await db.orderEscrow.findUniqueOrThrow({where:{orderId}})).state).toBe('RELEASED');
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0]).toMatchObject({escrow:'0',available:'940'});
  expect(await db.ledgerJournal.count({where:{sourceType:'ESCROW_RELEASE',sourceId:orderId}})).toBe(1);
  expect((await db.riderOperation.findUniqueOrThrow({where:{userId:rider.id}})).currentMissionId).toBeNull();
  const c=await checkout(),cp=await payments.start(c.i,c.x.id,c.d);
  provider.outcomes.set(cp.id,{...success,paymentId:cp.id,providerReference:'mock-'+cp.id});
  await payments.refresh(c.i,c.x.id);
  const oid=c.x.orders[0].id;
  await db.riderOperation.update({where:{userId:rider.id},data:{...at(15.3),available:true}});
  const mid=await journey(oid),wrongIssue=await issue(mid);
  for(let n=0;n<5;n++)expect((await confirmation.verify(ri,mid,{requestId:randomUUID(),issueId:wrongIssue,expectedRevision:8,code:'9999'})).remainingAttempts).toBe(4-n);
  expect((await db.orderEscrow.findUniqueOrThrow({where:{orderId:oid}})).state).toBe('DISPUTED');
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0]).toMatchObject({escrow:'0',available:'940',disputed:'940'});
  expect((await db.checkout.findUniqueOrThrow({where:{id:c.x.id}})).status).toBe('PAID_ESCROW');
  await expect(confirmation.verify(ri,mid,{requestId:randomUUID(),issueId:wrongIssue,expectedRevision:8,code:'0123'})).rejects.toThrow();
  await expect(db.$transaction(tx=>escrow.releaseInTransaction(tx,mid))).rejects.toThrow();
  expect(await db.ledgerJournal.count({where:{sourceType:'DISPUTE_HOLD',sourceId:oid}})).toBe(1);
  expect((await ledger.trialBalance(ai)).currencies.every(v=>v.balanced)).toBe(true);
  const dashboard = new DashboardService(db);
  await expect(dashboard.get(a.i)).rejects.toThrow();
  const overview = await dashboard.get(ai);
  expect(overview).toMatchObject({
    role: 'ADMIN', deliveries: 1,
    protectedFunds: [{ currency: 'USD', disputed: '1300', held: '0', total: '1300' },
      { currency: 'CDF', total: '0' }],
  });
  if (overview.role !== 'ADMIN') throw new Error('Unexpected dashboard');
  expect(overview.activity?.reduce((n, row) => n + row.orders, 0)).toBe(2);
  expect(overview.recentOrders).toHaveLength(2);
  const producer = await dashboard.get(fi);
  expect(producer).toMatchObject({
    role: 'FARMER',
    balances: [{ currency: 'USD', available: '940', disputed: '940' }, { currency: 'CDF', available: '0' }],
    sales: [{ currency: 'USD', gross: '1000', net: '940' }, { currency: 'CDF', gross: '0' }],
  });
  if (producer.role !== 'FARMER') throw new Error('Unexpected dashboard');
  expect(producer.sales[0].daily).toHaveLength(7);
  expect(JSON.stringify(producer)).not.toContain(a.i.userId);
  expect(await dashboard.get(ri)).toMatchObject({ role: 'RIDER', recent: [] });
  // CI-only credentials; real FinancialPinService grants and consumption.
  await db.user.update({where:{id:farmerId},data:{passwordHash:'ci-only-not-a-login-secret'}});
  const profile=await db.partnerProfile.findUniqueOrThrow({where:{userId_role:{userId:farmerId,role:'FARMER'}}});
  const dest=await db.payoutDestination.create({data:{userId:farmerId,operatorCode:'MPESA',phone:farmer.phone,holderName:'Test Farmer',profileRevision:profile.revision,status:'VERIFIED',phoneVerifiedAt:new Date(Date.now()-86400001),protectedUntil:new Date(Date.now()-1000),reviewedAt:new Date(),reviewedBy:admin.id,reason:'CI holder verification'}});
  const pinHash=await argon2.hash(digest('ci-only',financialPinScope(farmerId),'0123'),{type:argon2.argon2id});
  await db.financialPin.create({data:{userId:farmerId,hash:pinHash}});
  const cfg={jwtSecret:'ci-only',pepper:'ci-only',sms:'mock' as const};
  const pin=new FinancialPinService(db,cfg,{sendOtp:async()=>undefined} as unknown as SmsSender,rate);
  class TestDisbursementProvider extends ConfiguredDisbursementProvider{
   starts:DisbursementRequest[]=[];
   outcomes=new Map<string,ProviderResult>();
   override async start(d:DisbursementRequest){this.starts.push(d);return super.start(d);}
   override async check(id:string,ref:string|null){return this.outcomes.get(id)??super.check(id,ref);}
  }
  const outgoing=new TestDisbursementProvider({nodeEnv:'test',paymentProvider:'mock'} as Environment);
  const disburse=new DisbursementService(db,ledger,pin,outgoing,cfg,rate);
  const terms={currency:'USD',fixedFee:'20',minimum:'100',maximum:'900',dailyLimit:'2000'};
  await expect(disburse.quote(fi,{destinationId:dest.id,currency:'USD',amountMinor:'500'})).rejects.toThrow('non configurés');
  const rule=await disburse.saveRule(ai,terms);
  expect((await disburse.saveRule(ai,terms)).id).toBe(rule.id);
  const quote=await disburse.quote(fi,{destinationId:dest.id,currency:'USD',amountMinor:'500'});
  expect(quote).toMatchObject({gross:'500',fee:'20',net:'480',ruleId:rule.id});
  const withdrawal=async(amountMinor:string)=>{
   const requestId=randomUUID(),grant=await pin.authorize(fi,{pin:'0123',intentId:requestId,destinationId:dest.id,amountMinor,currency:'USD'},'127.0.0.1');
   return {requestId,destinationId:dest.id,currency:'USD',amountMinor,ruleId:rule.id,expectedFee:'20',authorization:grant.authorization};
  };
  const w=await withdrawal('500');
  await expect(disburse.withdraw(fi,{...w,expectedFee:'21'})).rejects.toThrow('Tarif modifié');
  const concurrent=await Promise.all([disburse.withdraw(fi,w),disburse.withdraw(fi,w)]);
  expect(concurrent.map(v=>v.replayed).sort()).toEqual([false,true]);
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0]).toMatchObject({available:'440',withdrawalPending:'500',disputed:'940'});
  await expect(disburse.withdraw(fi,{...w,requestId:randomUUID()})).rejects.toThrow();
  const start=await Promise.all([disburse.dispatch(ai,w.requestId),disburse.dispatch(ai,w.requestId)]);
  expect(start[0].id).toBe(w.requestId);expect(outgoing.starts).toHaveLength(1);
  await expect(disburse.cancel(fi,w.requestId)).rejects.toThrow();
  outgoing.outcomes.set(w.requestId,{state:'SUCCESS',paymentId:w.requestId,providerReference:'mock-out-'+w.requestId,currency:'USD',amount:'479'});
  expect((await disburse.refresh(ai,w.requestId)).state).toBe('UNKNOWN');
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0].withdrawalPending).toBe('500');
  outgoing.outcomes.set(w.requestId,{state:'FAILED',paymentId:w.requestId,providerReference:'mock-out-'+w.requestId,currency:'USD',amount:'480'});
  expect((await disburse.refresh(ai,w.requestId)).state).toBe('FAILED');
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0]).toMatchObject({available:'940',withdrawalPending:'0'});
  const w2=await withdrawal('500');await disburse.withdraw(fi,w2);await disburse.dispatch(ai,w2.requestId);
  outgoing.outcomes.set(w2.requestId,{state:'SUCCESS',paymentId:w2.requestId,providerReference:'mock-out-'+w2.requestId,currency:'USD',amount:'480'});
  const settle=await Promise.all([disburse.refresh(ai,w2.requestId),disburse.refresh(ai,w2.requestId)]);
  expect(settle.every(v=>v.state==='SUCCEEDED')).toBe(true);
  expect(await db.ledgerJournal.count({where:{sourceType:'FARMER_PAYOUT_SETTLE',sourceId:w2.requestId}})).toBe(1);
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0]).toMatchObject({available:'440',withdrawalPending:'0',disputed:'940'});
  const w3=await withdrawal('200');await disburse.withdraw(fi,w3);
  expect((await disburse.cancel(fi,w3.requestId)).state).toBe('CANCELLED');
  expect((await wallet.balances(fi,farmerId,{currency:'USD'})).currencies[0].available).toBe('440');
  await expect(disburse.detail(b.i,w2.requestId,'CUSTOMER')).rejects.toThrow();
  const rr={requestId:randomUUID(),reason:'Refund late verified capture'};
  await expect(disburse.refund(ai,p.id,rr)).rejects.toThrow();
  const refund=await disburse.refund(ai,late.id,rr);
  expect(refund).toMatchObject({state:'RESERVED',gross:'1300',fee:'0',net:'1300'});
  await expect(disburse.dispatch(ai,rr.requestId)).rejects.toThrow('Second administrateur');
  const admin2=await db.user.create({data:{phone:'+2438'+String(Math.floor(Math.random()*100000000)).padStart(8,'0'),pinHash:'ci-only',role:'ADMIN',superAdmin:true}});
  const as2=await db.session.create({data:{userId:admin2.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:new Date()}});
  const ai2={userId:admin2.id,role:'ADMIN',phone:admin2.phone,sessionId:as2.id};
  await disburse.dispatch(ai2,rr.requestId);
  expect(outgoing.starts.at(-1)).toMatchObject({kind:'REFUND',originalPaymentReference:'mock-'+late.id,amount:'1300'});
  outgoing.outcomes.set(rr.requestId,{state:'SUCCESS',paymentId:rr.requestId,providerReference:'mock-out-'+rr.requestId,currency:'USD',amount:'1300'});
  expect((await disburse.refresh(ai2,rr.requestId)).state).toBe('SUCCEEDED');
  expect((await disburse.detail(b.i,rr.requestId,'CUSTOMER')).state).toBe('SUCCEEDED');
  await expect(disburse.detail(a.i,rr.requestId,'CUSTOMER')).rejects.toThrow();
  await expect(disburse.refund(ai,late.id,{...rr,requestId:randomUUID()})).rejects.toThrow();
  const final=await db.disbursement.findUniqueOrThrow({where:{id:rr.requestId}});
  await expect(db.$transaction(tx=>ledger.reverseInTransaction(tx,final.finalJournalId!,'Prohibited generic reversal'))).rejects.toThrow();
  expect((await ledger.trialBalance(ai)).currencies.every(v=>v.balanced)).toBe(true);
  const reconciler=new ReconciliationService(db,ledger),n=new Date(),begin=new Date(n.getTime()-3600000);
  // Closed period containing the earlier synthetic confirmations.
  const statement={provider:'mock',currency:'USD',periodStart:begin.toISOString(),periodEnd:n.toISOString(),complete:false,sourceReference:'CI-'+randomUUID(),lines:[
   {direction:'IN',providerReference:'mock-'+p.id,merchantId:p.id,amount:'1300',occurredAt:(await db.paymentIntent.findUniqueOrThrow({where:{id:p.id}})).capturedAt!.toISOString()},
   {direction:'OUT',providerReference:'mock-out-'+w2.requestId,merchantId:w2.requestId,amount:'479',occurredAt:(await db.disbursement.findUniqueOrThrow({where:{id:w2.requestId}})).settledAt!.toISOString()},
   {direction:'IN',providerReference:'unmatched-'+randomUUID(),amount:'100',occurredAt:begin.toISOString()}
  ]};
  const before=await db.ledgerJournal.count();
  const report=await reconciler.importStatement(ai,statement);
  expect(report.summary).toMatchObject({statementCount:3,matchedCount:1,findingCount:2,statementIn:'1400',statementOut:'479'});
  const findings=await reconciler.findings(ai,{page:1,limit:20},report.id);
  expect(findings.items.map(x=>x.code).sort()).toEqual(['AMOUNT_MISMATCH','UNKNOWN_REFERENCE']);
  expect((await reconciler.importStatement(ai,{...statement,lines:[...statement.lines].reverse()})).replayed).toBe(true);
  await expect(reconciler.importStatement(ai,{...statement,complete:true})).rejects.toThrow('déjà utilisée');
  await expect(reconciler.importStatement(ai,{...statement,sourceReference:randomUUID(),lines:[statement.lines[0],statement.lines[0]]})).rejects.toThrow();
  const full=await reconciler.importStatement(ai,{...statement,complete:true,sourceReference:randomUUID()});
  expect((await reconciler.findings(ai,{page:1,limit:100},full.id)).items.some(x=>x.code==='MISSING_FROM_STATEMENT')).toBe(true);
  const finding=findings.items[0];
  const alerts = new AlertsService(db);
  const page = { page: 1, limit: 100 };
  const incident = await db.missionIncident.findFirstOrThrow({ where: { missionId: mid, kind: 'OTP_LOCKED' } });
  const incidents = await alerts.list(ai, { ...page, source: 'INCIDENT', priority: 1 });
  expect(incidents.items.some(row => row.sourceId === incident.id)).toBe(true);
  await expect(alerts.summary(a.i)).rejects.toThrow();
  const agent = await db.user.create({ data: {
    phone: '+2438' + String(Math.floor(Math.random()*100000000)).padStart(8,'0'),
    pinHash: 'ci-only', role: 'ADMIN',
    permissions: { create: ['alerts.read','reconciliation.read','disputes.approve'].map(permission => ({ permission })) },
  } });
  const agentSession = await db.session.create({ data: { userId: agent.id, expiresAt: new Date(Date.now()+600000) } });
  const actor = { role: 'ADMIN', userId: agent.id, sessionId: agentSession.id, phone: agent.phone };
  await expect(alerts.list(actor, page)).rejects.toThrow();
  await db.session.update({ where: { id: agentSession.id }, data: { mfaVerifiedAt: new Date() } });
  await expect(alerts.list(actor, { ...page, source: 'INCIDENT' })).rejects.toThrow();
  await expect(dashboard.get(actor)).rejects.toThrow();
  await db.userPermission.create({ data: { userId: agent.id, permission: 'orders.read' } });
  const limited = await dashboard.get(actor);
  expect(limited).toMatchObject({ deliveries: null, openDisputes: null, protectedFunds: null });
  if (limited.role !== 'ADMIN') throw new Error('Unexpected dashboard');
  expect(limited.recentOrders?.every(row => row.buyer === null && row.delivery === null)).toBe(true);
  const visible = await alerts.list(actor, page);
  expect(visible.items.every(row => row.source === 'RECONCILIATION')).toBe(true);
  expect((await alerts.summary(actor)).every(row => row.source === 'RECONCILIATION')).toBe(true);
  const matching = visible.items.filter(row => row.sourceId === finding.id);
  expect(matching).toHaveLength(1);
  const alertId = matching[0].id;
  await expect(alerts.acknowledge(actor, alertId)).rejects.toThrow();
  await db.userPermission.create({ data: { userId: agent.id, permission: 'alerts.acknowledge' } });
  await expect(alerts.acknowledge(actor, incidents.items[0].id)).rejects.toThrow();
  const claims = await Promise.allSettled([alerts.acknowledge(ai, alertId), alerts.acknowledge(actor, alertId)]);
  expect(claims.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  const winner = claims[0].status === 'fulfilled' ? ai : actor;
  const claimed = await alerts.acknowledge(winner, alertId);
  expect(claimed).toMatchObject({ status: 'ACKNOWLEDGED', acknowledgedBy: winner.userId });
  expect(await db.reconciliationReview.count({ where: { findingId: finding.id } })).toBe(0);
  await reconciler.review(ai,finding.id,'Examiné sans ajustement des fonds');
  expect((await reconciler.findings(ai,{page:1,limit:20,review:'OPEN'},report.id)).total).toBe(1);
  await expect(db.reconciliationFinding.update({where:{id:finding.id},data:{code:'STATUS_MISMATCH'}})).rejects.toThrow();
  await expect(reconciler.runs(a.i,{page:1,limit:20})).rejects.toThrow();
  await expect(alerts.acknowledge(winner, alertId)).rejects.toThrow();
  expect((await alerts.list(actor, { ...page, status: 'CLOSED' })).items).toContainEqual(
    expect.objectContaining({ id: alertId, acknowledgedBy: winner.userId, closedAt: expect.any(Date) }),
  );
  const disputes = new DisputesService(db, ledger);
  const dispute = await disputes.open(c.i, oid, 'Contrôle du dossier de livraison');
  expect((await alerts.list(ai, { ...page, source: 'DISPUTE' })).items).toContainEqual(
    expect.objectContaining({ sourceId: dispute.id, priority: 1, status: 'OPEN' }),
  );
  await disputes.propose(ai, dispute.id, 'DISMISS', 'Clôture de contrôle sans opération financière');
  await disputes.approve(actor, dispute.id);
  expect((await alerts.list(ai, { ...page, source: 'DISPUTE', status: 'CLOSED' })).items).toContainEqual(
    expect.objectContaining({ sourceId: dispute.id, status: 'CLOSED' }),
  );
  const control=await reconciler.controls(ai);
  expect(control.controls.find(x=>x.code==='LEDGER_PROJECTION_MISMATCH')?.count).toBe('0');
  expect(await db.ledgerJournal.count()).toBe(before);
  await riderPay.accrue(ai, missionId);
  expect(await dashboard.get(ri)).toMatchObject({
    recent: [{ missionId, amount: '125', paid: false }],
    earnings: [{ currency: 'USD', total: '125', pending: '125', paid: '0' }, { currency: 'CDF', total: '0' }],
  });
  const riderSettlement = { riderId: rider.id, currency: 'USD', missionIds: [missionId],
    requestId: randomUUID(), reference: randomUUID(), method: 'BANK', proofReference: randomUUID(),
    paidAt: new Date().toISOString() };
  await expect(riderPay.settle(ai, riderSettlement)).rejects.toThrow('Solde comptable insuffisant');
  expect(await db.riderSettlementLine.count({ where: { missionId } })).toBe(0);
  // Simulate the PSP remittance in the disposable database before recording the payout.
  await db.$transaction(async tx => {
    await ledger.lockInTransaction(tx);
    const bank = await ledger.accountInTransaction(tx, 'BANK_CASH', 'USD');
    const clearing = await ledger.accountInTransaction(tx, 'PSP_CLEARING', 'USD');
    await ledger.postInTransaction(tx, {
      currency: 'USD', sourceType: 'PSP_SETTLEMENT', sourceId: randomUUID(), memo: 'Synthetic CI remittance',
      entries: [{ accountId: bank.id, side: 'DEBIT', amount: 125n },
        { accountId: clearing.id, side: 'CREDIT', amount: 125n }],
    });
  });
  await riderPay.settle(ai, riderSettlement);
  expect(await dashboard.get(ri)).toMatchObject({
    recent: [{ missionId, paid: true }],
    earnings: [{ currency: 'USD', total: '125', pending: '0', paid: '125' }, { currency: 'CDF', total: '0' }],
  });
  const registers = new RegistersService(db);
  await expect(registers.list(fi, {})).rejects.toThrow();
  await expect(registers.list(actor, { source: 'PAYMENT' })).rejects.toThrow();
  await expect(registers.exportCsv(actor, {})).rejects.toThrow();
  expect(await registers.settings(actor)).toMatchObject({ sources: ['ORDER'], operators: null, exportAllowed: false });
  await registers.save(actor, { pageSize: 1, days: 7, currency: 'USD' });
  const limitedRegister = await registers.list(actor, {});
  expect(limitedRegister.limit).toBe(1);
  expect(limitedRegister.items).toHaveLength(1);
  expect(limitedRegister.items[0].source).toBe('ORDER');
  expect((await registers.settings(ai)).preferences).toEqual({ pageSize: 20, days: 30, currency: 'ALL' });
  const orderRef = (await db.farmerOrder.findUniqueOrThrow({ where: { id: orderId } })).reference;
  expect((await registers.search(actor, orderRef.toLowerCase())).entries).toContainEqual(
    expect.objectContaining({ id: orderId, source: 'ORDER', amount: '1000' }));
  expect(await registers.search(actor, p.id)).toEqual({ entries: [], users: [] });
  expect((await registers.search(ai, admin.phone)).users).toEqual([{ id: admin.id, role: 'ADMIN', name: null }]);
  expect((await registers.search(ai, p.id)).entries).toContainEqual(expect.objectContaining({ id: p.id, source: 'PAYMENT' }));
  const allRecords = await registers.list(ai, { limit: 100 });
  expect(allRecords.items.map(r => r.source)).toEqual(expect.arrayContaining([
    'ORDER', 'MISSION', 'PAYMENT', 'WITHDRAWAL', 'REFUND', 'RIDER_SETTLEMENT',
  ]));
  expect(() => JSON.stringify(allRecords)).not.toThrow();
  expect((await registers.report(ai, { source: 'RIDER_SETTLEMENT' })).groups).toEqual([
    { source: 'RIDER_SETTLEMENT', status: 'PAID', currency: 'USD', count: 1, total: '125' },
  ]);
  expect((await registers.report(ai, { source: 'MISSION', status: 'DELIVERED' })).groups).toContainEqual(
    expect.objectContaining({ currency: null, total: null, count: 1 }));
  const registerCsv = await registers.exportCsv(ai, { source: 'ORDER', reference: orderRef });
  expect(registerCsv).toContain(orderRef);
  expect(registerCsv).not.toContain(admin.phone);
  expect(await db.accessAudit.count({ where: { actorId: ai.userId, action: 'REGISTER_EXPORTED' } })).toBe(1);
  const audit = new AuditService(db);
  await expect(audit.list(actor, page)).rejects.toThrow();
  await expect(audit.list(a.i, page)).rejects.toThrow();
  const ackHistory = await audit.list(ai, { ...page, action: 'ALERT_ACKNOWLEDGED', targetId: alertId });
  expect(ackHistory.summary).toEqual({ total: 1, administrators: 1, categories: 1 });
  expect(ackHistory.items[0]).toMatchObject({ actorId: winner.userId, actorRole: 'ADMIN',
    details: { before: 'OPEN', after: 'ACKNOWLEDGED' } });
  const auditId = ackHistory.items[0].id;
  expect(await audit.detail(ai, auditId)).toEqual(ackHistory.items[0]);
  await expect(audit.detail(actor, auditId)).rejects.toThrow();
  await expect(audit.detail(ai, randomUUID())).rejects.toThrow();
  const preferencesLog = await audit.list(ai, { ...page, category: 'SETTINGS', actorId: actor.userId, term: 'preferences' });
  expect(preferencesLog.items).toHaveLength(1);
  expect(preferencesLog.items[0].details).toEqual({
    before: { days: 30, pageSize: 20, currency: 'ALL' }, after: { days: 7, pageSize: 1, currency: 'USD' },
  });
  const ticketLog = await audit.list(ai, { ...page, targetId: ticket.id });
  expect(ticketLog.items).toHaveLength(2);
  expect(JSON.stringify(ticketLog)).not.toContain('privée');
  await expect(db.accessAudit.update({ where: { id: auditId }, data: { action: 'CHANGED' } }))
    .rejects.toThrow('Audit history is append-only');
  await expect(db.accessAudit.delete({ where: { id: auditId } })).rejects.toThrow('Audit history is append-only');
  expect(await audit.detail(ai, auditId)).toEqual(ackHistory.items[0]);
  // Poll claims do not reissue transfers or select terminal successes.
  const poller=new ReconciliationPoller(db,'mock',payments,disburse);
  expect((await poller.claim()).some(x=>x.subjectId===w2.requestId)).toBe(false);
  expect(outgoing.starts).toHaveLength(3);
 },60000);
 it('masks products after KYC revision changes but allows releasing existing reservations',async()=>{
  const id=await product(10),ref=randomUUID();await svc.reserve(id,ref,2,future());
  await db.partnerProfile.update({where:{userId_role:{userId:farmerId,role:'FARMER'}},data:{revision:{increment:1}}});
  await expect(svc.reserve(id,randomUUID(),1,future())).rejects.toThrow('Produit indisponible');
  await svc.settle(ref,'RELEASE');expect((await svc.read(id)).reserved).toBe(0);
 });
});
