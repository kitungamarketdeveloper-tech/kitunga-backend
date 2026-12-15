import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/database/prisma.service';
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
 it('masks products after KYC revision changes but allows releasing existing reservations',async()=>{
  const id=await product(10),ref=randomUUID();await svc.reserve(id,ref,2,future());
  await db.partnerProfile.update({where:{userId_role:{userId:farmerId,role:'FARMER'}},data:{revision:{increment:1}}});
  await expect(svc.reserve(id,randomUUID(),1,future())).rejects.toThrow('Produit indisponible');
  await svc.settle(ref,'RELEASE');expect((await svc.read(id)).reserved).toBe(0);
 });
});
