import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/database/prisma.service';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import type { JournalInput } from '../src/modules/ledger/ledger.policy';
import { DeliveryConfirmationService } from '../src/modules/orders/delivery-confirmation.service';
import type { AuthRateLimit } from '../src/modules/auth/rate-limit.service';
import { TrackingService } from '../src/modules/orders/tracking.service';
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
  const tracking=new TrackingService(db,cache,new RoutingService({routingOsrmUrl:undefined} as ConstructorParameters<typeof RoutingService>[0],cache));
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
  await orders.cancel(i,x.id);expect((await svc.read(id)).reserved).toBe(0);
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
 it('masks products after KYC revision changes but allows releasing existing reservations',async()=>{
  const id=await product(10),ref=randomUUID();await svc.reserve(id,ref,2,future());
  await db.partnerProfile.update({where:{userId_role:{userId:farmerId,role:'FARMER'}},data:{revision:{increment:1}}});
  await expect(svc.reserve(id,randomUUID(),1,future())).rejects.toThrow('Produit indisponible');
  await svc.settle(ref,'RELEASE');expect((await svc.read(id)).reserved).toBe(0);
 });
});
