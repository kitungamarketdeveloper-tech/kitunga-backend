import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { MAX_STOCK, nextBalance, stockStatus,orderedReservations,canSettle,settlementTarget,type ReservationInput } from './inventory.policy';
import { publicProductWhere } from '../catalog/publication.policy';
import type { InventoryQuery,ReservationQuery } from './inventory.dto';
type Tx=Prisma.TransactionClient;
@Injectable()
export class InventoryService {
 constructor(private readonly db:PrismaService){}
 // Consistent lock ordering: access/catalog lock, then inventory row. Future order flows must use this same order.
 private async globalLock(tx:Tx){await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;}
 private transaction<T>(fn:(tx:Tx)=>Promise<T>){return this.db.$transaction(async tx=>{await this.globalLock(tx);return fn(tx);});}
 private async product(tx:Tx,id:string,actor?:string){const p=await tx.product.findUnique({where:{id},include:{farmer:true,category:{include:{parent:true}}}});if(!p||actor&&p.farmerId!==actor)throw new NotFoundException();if(actor&&(!p.farmer.active||p.farmer.role!=='FARMER'))throw new ForbiddenException();return p;}
 private async lock(tx:Tx,id:string){await tx.inventory.upsert({where:{productId:id},create:{productId:id},update:{}});await tx.$queryRaw`SELECT "productId" FROM "inventory" WHERE "productId"=${id} FOR UPDATE`;return tx.inventory.findUniqueOrThrow({where:{productId:id}});}
 private async movement(tx:Tx,id:string,kind:string,physicalDelta:number,reservedDelta:number,reason:string,actorId?:string,adjustmentKey?:string){const b=await this.lock(tx,id);let next;try{next=nextBalance(b,physicalDelta,reservedDelta);}catch{throw new ConflictException('Quantité indisponible ou stock invalide');}const stock=await tx.inventory.update({where:{productId:id},data:next});const movement=await tx.stockMovement.create({data:{productId:id,kind,physicalDelta,reservedDelta,physicalAfter:next.physical,reservedAfter:next.reserved,reason,actorId,adjustmentKey}});return {stock,movement};}
 private view(id:string,b:{physical:number;reserved:number;lowThreshold:number}|null){const physical=b?.physical??0,reserved=b?.reserved??0,lowThreshold=b?.lowThreshold??0,available=physical-reserved;return {productId:id,physical,reserved,available,lowThreshold,status:stockStatus(available,lowThreshold)};}
 async read(id:string,actor?:string){const p=await this.product(this.db,id,actor);return {...this.view(id,await this.db.inventory.findUnique({where:{productId:id}})),unit:p.unit};}
 async history(id:string,q:InventoryQuery,actor?:string){await this.product(this.db,id,actor);const where={productId:id};const [items,total]=await this.db.$transaction([this.db.stockMovement.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.stockMovement.count({where})]);return {items,total,page:q.page,limit:q.limit};}
 adjust(id:string,actor:string,delta:number,reason:string,requestId:string){
  if(!Number.isInteger(delta)||delta===0||Math.abs(delta)>MAX_STOCK||reason.trim().length<5||reason.trim().length>500||!requestId)throw new BadRequestException('Variation, motif ou référence invalide');
  return this.transaction(async tx=>{
   const p=await this.product(tx,id,actor);
   const old=await tx.stockMovement.findUnique({where:{productId_adjustmentKey:{productId:id,adjustmentKey:requestId}}});
   if(old){if(old.actorId!==actor||old.kind!=='ADJUST'||old.physicalDelta!==delta||old.reason!==reason.trim())throw new ConflictException('Référence utilisée avec des données différentes');
    return {...this.view(id,await tx.inventory.findUnique({where:{productId:id}})),unit:p.unit,movementId:old.id,replayed:true};
   }
   const {stock,movement}=await this.movement(tx,id,'ADJUST',delta,0,reason.trim(),actor,requestId);
   return {...this.view(id,stock),unit:p.unit,movementId:movement.id,replayed:false};
  });
 }
 threshold(id:string,actor:string,lowThreshold:number){if(!Number.isInteger(lowThreshold)||lowThreshold<0||lowThreshold>MAX_STOCK)throw new BadRequestException('Seuil invalide');return this.transaction(async tx=>{const p=await this.product(tx,id,actor);const before=await this.lock(tx,id);const b=await tx.inventory.update({where:{productId:id},data:{lowThreshold}});if(before.lowThreshold!==lowThreshold)await tx.accessAudit.create({data:{actorId:actor,targetId:id,action:'STOCK_THRESHOLD_CHANGED',details:{before:before.lowThreshold,after:lowThreshold}}});return {...this.view(id,b),unit:p.unit};});}
 async list(q:InventoryQuery,actor?:string){
  if(actor){const u=await this.db.user.findUnique({where:{id:actor},select:{active:true,role:true}});if(!u?.active||u.role!=='FARMER')throw new ForbiddenException();}
  const where=actor?{farmerId:actor}:{};
  const [items,total]=await this.db.$transaction([this.db.product.findMany({where,select:{id:true,name:true,unit:true,farmerId:true,active:true,blocked:true,inventory:true},orderBy:{id:'asc'},skip:(q.page-1)*q.limit,take:q.limit}),this.db.product.count({where})]);
  return {items:items.map(({inventory,...p})=>({...p,...this.view(p.id,inventory)})),total,page:q.page,limit:q.limit};
 }
 async reservations(id:string,q:ReservationQuery,actor?:string){
  await this.product(this.db,id,actor);const where={productId:id,status:q.status};
  const [items,total]=await this.db.$transaction([this.db.stockReservation.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.stockReservation.count({where})]);
  const now=new Date();return {items:items.map(r=>({...r,awaitingExpiry:r.status==='ACTIVE'&&r.expiresAt<=now})),total,page:q.page,limit:q.limit};
 }
 // Internal only: call within the same transaction as order creation. Never expose client reservation mutations.
 async reserveManyInTransaction(tx:Tx,items:readonly ReservationInput[]){
  await this.globalLock(tx);
  let ordered:ReservationInput[];try{ordered=orderedReservations(items,new Date());}catch{throw new BadRequestException('Réservation invalide');}
  const results=[];
  for(const i of ordered){
   const old=await tx.stockReservation.findUnique({where:{reference:i.reference}});
   if(old){
    if(old.productId!==i.productId||old.quantity!==i.quantity||old.expiresAt.getTime()!==i.expiresAt.getTime()||old.status!=='ACTIVE'||old.expiresAt<=new Date())throw new ConflictException('Référence déjà utilisée');
    results.push(old);continue;
   }
   if(i.expiresAt<=new Date())throw new ConflictException('Réservation expirée');
   if(!await tx.product.findFirst({where:{id:i.productId,...publicProductWhere},select:{id:true}}))throw new ConflictException('Produit indisponible');
   await this.movement(tx,i.productId,'RESERVE',0,i.quantity,i.reference);
   results.push(await tx.stockReservation.create({data:{productId:i.productId,reference:i.reference,quantity:i.quantity,expiresAt:i.expiresAt}}));
  }
  // Return in caller order; writes use a stable lock order.
  const byRef=new Map(results.map(r=>[r.reference,r]));return items.map(i=>byRef.get(i.reference)!);
 }
 reserve(id:string,reference:string,quantity:number,expiresAt:Date){return this.transaction(async tx=>(await this.reserveManyInTransaction(tx,[{productId:id,reference,quantity,expiresAt}]))[0]);}
 async settleInTransaction(tx:Tx,reference:string,action:'RELEASE'|'CONSUME'|'EXPIRE'){
  await this.globalLock(tx);
  const r=await tx.stockReservation.findUnique({where:{reference}});if(!r)throw new NotFoundException();
  const now=new Date(),decision=canSettle(r.status,r.expiresAt,action,now);
  if(decision==='REPLAY')return r;
  if(decision==='CONFLICT')throw new ConflictException('Transition de réservation non autorisée');
  await this.movement(tx,r.productId,action,action==='CONSUME'?-r.quantity:0,-r.quantity,reference);
  return tx.stockReservation.update({where:{id:r.id},data:{status:settlementTarget(action),settledAt:now}});
 }
 settle(reference:string,action:'RELEASE'|'CONSUME'|'EXPIRE'){return this.transaction(tx=>this.settleInTransaction(tx,reference,action));}
 async expireBatch(){
  const rows=await this.db.stockReservation.findMany({where:{status:'ACTIVE',expiresAt:{lte:new Date()},checkoutHold:{is:null}},orderBy:[{expiresAt:'asc'},{id:'asc'}],take:100,select:{reference:true}});
  let expired=0;
  for(const r of rows){try{await this.settle(r.reference,'EXPIRE');expired++;}catch(e){if(!(e instanceof ConflictException))console.error('Stock reservation expiry failed');}}
  return expired;
 }
}
