import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type DeliveryTariff,type DeliveryQuote } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can,type Permission } from '../roles/permissions';
import { calculateDelivery,deliveryTotal,validFeeRule,validRing } from './delivery.policy';
import { checkoutStatus } from './checkout.policy';
import type { ZoneDto,ZoneUpdateDto,TariffDto } from './delivery.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
type Leg={orderId:string;reference:string;distanceMeters:number|null;originZoneId:string|null;destinationZoneId:string|null};
function tariffView(t:DeliveryTariff){return {...t,fixedFee:t.fixedFee.toString(),perKmFee:t.perKmFee.toString(),minFee:t.minFee.toString(),maxFee:t.maxFee?.toString()??null};}
function quoteView(q:DeliveryQuote,admin:boolean,status:string,expiresAt:Date){
 const legs=Array.isArray(q.legs)?q.legs:[];
 return {checkoutId:q.checkoutId,status,expiresAt,method:q.method,fee:q.fee.toString(),totalAmount:q.total.toString(),createdAt:q.createdAt,paymentEnabled:false,
 ...(admin?{legs}: {})};
}
@Injectable()
export class DeliveryService{
 constructor(private readonly db:PrismaService){}
 private async principal(tx:Tx,i:Identity,role:'CUSTOMER'|'ADMIN',permission?:Permission){
  if(i.role!==role)throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==role)throw new UnauthorizedException();
  if(role==='ADMIN'&&(!s.mfaVerifiedAt||!permission||!can(s.user,permission)))throw new ForbiddenException();
 }
 private async locked<T>(i:Identity,role:'CUSTOMER'|'ADMIN',permission:Permission|undefined,fn:(tx:Tx)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   if(role==='CUSTOMER')await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'customer:'+i.userId},0))`;
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   await this.principal(tx,i,role,permission);return fn(tx);
  },{timeout:20000});
 }
 async zones(i:Identity){await this.principal(this.db,i,'ADMIN','delivery.read');return this.db.deliveryZone.findMany({orderBy:[{priority:'asc'},{code:'asc'}],take:500});}
 saveZone(i:Identity,d:ZoneDto|ZoneUpdateDto,id?:string){return this.locked(i,'ADMIN','delivery.manage',async tx=>{
  if(!validRing(d.ring)||!d.name.trim())throw new BadRequestException('Polygone ou nom invalide');
  const polygon={type:'Polygon',coordinates:[d.ring]};
  const [check]=await tx.$queryRaw<{valid:boolean}[]>`SELECT ST_IsValid(kitunga_zone_geometry(${JSON.stringify(polygon)}::jsonb)) AS valid`;
  if(!check.valid)throw new BadRequestException('Polygone invalide ou auto-intersecté');
  const old=id?await tx.deliveryZone.findUnique({where:{id}}):null;
  if(id&&!old)throw new NotFoundException();
  if(old&&(old.code!==d.code||!('expectedRevision' in d)||old.revision!==d.expectedRevision||old.revision>=2000000000))throw new ConflictException('Code immuable ou révision de zone obsolète');
  if(!old&&await tx.deliveryZone.findUnique({where:{code:d.code}}))throw new ConflictException('Code de zone déjà utilisé');
  if(!old&&await tx.deliveryZone.count()>=500)throw new ConflictException('Limite de zones');
  const data={name:d.name.trim(),polygon,priority:d.priority,active:d.active};
  const saved=old?await tx.deliveryZone.update({where:{id:old.id},data:{...data,revision:{increment:1}}}):await tx.deliveryZone.create({data:{code:d.code,...data}});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:saved.id,action:old?'DELIVERY_ZONE_UPDATED':'DELIVERY_ZONE_CREATED',details:{before:old?{name:old.name,polygon:old.polygon,priority:old.priority,active:old.active,revision:old.revision}:null,after:{...data,revision:saved.revision}}}});
  return saved;
 });}
 async tariffs(i:Identity,page:number,limit:number){
  await this.principal(this.db,i,'ADMIN','delivery.read');
  const [items,total]=await this.db.$transaction([this.db.deliveryTariff.findMany({orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(page-1)*limit,take:limit}),this.db.deliveryTariff.count()]);
  return {items:items.map(tariffView),total,page,limit};
 }
 saveTariff(i:Identity,d:TariffDto){return this.locked(i,'ADMIN','delivery.manage',async tx=>{
  const rule={fixedFee:BigInt(d.fixedFee),perKmFee:BigInt(d.perKmFee),minFee:BigInt(d.minFee),maxFee:d.maxFee==null?null:BigInt(d.maxFee),maxDistanceMeters:d.maxDistanceMeters};
  if(!validFeeRule(rule))throw new BadRequestException('Grille tarifaire invalide');
  const ids=[...new Set([d.originZoneId,d.destinationZoneId])];
  if(await tx.deliveryZone.count({where:{id:{in:ids},active:true}})!==ids.length)throw new ConflictException('Zones actives requises');
  const key={originZoneId:d.originZoneId,destinationZoneId:d.destinationZoneId,segment:d.segment,currency:d.currency};
  const old=await tx.deliveryTariff.findFirst({where:{...key,current:true}});
  if(old&&old.fixedFee===rule.fixedFee&&old.perKmFee===rule.perKmFee&&old.minFee===rule.minFee&&old.maxFee===rule.maxFee&&old.maxDistanceMeters===rule.maxDistanceMeters)return tariffView(old);
  if(old)await tx.deliveryTariff.update({where:{id:old.id},data:{current:false,retiredAt:new Date()}});
  const saved=await tx.deliveryTariff.create({data:{...key,...rule}});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:saved.id,action:'DELIVERY_TARIFF_VERSIONED',details:{previousId:old?.id??null,...key}}});
  return tariffView(saved);
 });}
 retire(i:Identity,id:string){return this.locked(i,'ADMIN','delivery.manage',async tx=>{
  const old=await tx.deliveryTariff.findUnique({where:{id}});if(!old)throw new NotFoundException();
  if(old.current){await tx.deliveryTariff.update({where:{id},data:{current:false,retiredAt:new Date()}});await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'DELIVERY_TARIFF_RETIRED',details:{}}});}
  return {id,current:false};
 });}
 private async legs(tx:Tx,id:string){
  return tx.$queryRaw<Leg[]>`SELECT g."orderId",g."reference",g."distanceMeters",a.id AS "originZoneId",b.id AS "destinationZoneId"
    FROM kitunga_order_geo g JOIN farmer_orders o ON o.id=g."orderId" JOIN checkouts c ON c.id=g."checkoutId"
    LEFT JOIN LATERAL (SELECT z.id FROM delivery_zones z WHERE z.active
     AND ST_Covers(kitunga_zone_geometry(z.polygon),kitunga_snapshot_geography(o."pickupSnapshot")::geometry)
     ORDER BY z.priority,z.code LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT z.id FROM delivery_zones z WHERE z.active
     AND ST_Covers(kitunga_zone_geometry(z.polygon),kitunga_snapshot_geography(c."deliverySnapshot")::geometry)
     ORDER BY z.priority,z.code LIMIT 1) b ON true
    WHERE g."checkoutId"=${id} ORDER BY g."reference"`;
 }
 quote(i:Identity,id:string){return this.locked(i,'CUSTOMER',undefined,async tx=>{
  const c=await tx.checkout.findFirst({where:{id,customerId:i.userId},include:{deliveryQuote:true,holds:{include:{reservation:true}}}});
  if(!c)throw new NotFoundException();
  if(c.deliveryQuote)return quoteView(c.deliveryQuote,false,checkoutStatus(c,new Date()),c.expiresAt);
  if(c.status!=='AWAITING_DELIVERY_QUOTE'||c.expiresAt<=new Date()||!c.holds.length||c.holds.some(h=>h.reservation.status!=='ACTIVE'||h.reservation.expiresAt<=new Date()))throw new ConflictException('Checkout ou réservations indisponibles');
  const legs=await this.legs(tx,id);if(!legs.length)throw new ConflictException('Aucune commande à livrer');
  if(legs.some(l=>l.distanceMeters===null))throw new ConflictException('Coordonnées de collecte ou livraison manquantes');
  const snapshots:Prisma.InputJsonObject[]=[],fees:bigint[]=[];
  for(const l of legs){
   if(l.distanceMeters===null)throw new ConflictException('Coordonnées de collecte ou livraison manquantes');
   if(!l.originZoneId||!l.destinationZoneId)throw new ConflictException('Zone de collecte ou livraison non desservie');
   const rule=await tx.deliveryTariff.findFirst({where:{originZoneId:l.originZoneId,destinationZoneId:l.destinationZoneId,segment:c.segment,currency:c.currency,current:true},include:{originZone:true,destinationZone:true}});
   if(!rule)throw new ConflictException('Tarif de livraison non configuré');
   let fee:bigint;try{fee=calculateDelivery(rule,l.distanceMeters);}catch{throw new ConflictException('Distance hors couverture ou montant invalide');}
   const zone=(z:typeof rule.originZone)=>({id:z.id,code:z.code,name:z.name,revision:z.revision});
   fees.push(fee);snapshots.push({orderId:l.orderId,reference:l.reference,distanceMeters:l.distanceMeters,origin:zone(rule.originZone),destination:zone(rule.destinationZone),tariffId:rule.id,fixedFee:rule.fixedFee.toString(),perKmFee:rule.perKmFee.toString(),minFee:rule.minFee.toString(),maxFee:rule.maxFee?.toString()??null,maxDistanceMeters:rule.maxDistanceMeters,fee:fee.toString()});
  }
  let totals;try{totals=deliveryTotal(c.subtotal,fees);}catch{throw new ConflictException('Montant total hors limites');}
  if(c.expiresAt<=new Date())throw new ConflictException('Checkout expiré');
  const q=await tx.deliveryQuote.create({data:{checkoutId:id,fee:totals.fee,total:totals.total,method:'WGS84_GEODESIC',legs:snapshots}});
  await tx.checkout.update({where:{id},data:{status:'DELIVERY_QUOTED',deliveryFee:totals.fee,totalAmount:totals.total}});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:i.userId,action:'DELIVERY_QUOTED',details:{checkoutId:id,fee:totals.fee.toString(),total:totals.total.toString(),currency:c.currency}}});
  return quoteView(q,false,'DELIVERY_QUOTED',c.expiresAt);
 });}
 async getQuote(i:Identity,id:string,role:'CUSTOMER'|'ADMIN'){
  return this.db.$transaction(async tx=>{
   await this.principal(tx,i,role,role==='ADMIN'?'orders.read':undefined);
   const c=await tx.checkout.findFirst({where:{id,...(role==='CUSTOMER'?{customerId:i.userId}:{})},include:{deliveryQuote:true}});
   if(!c)throw new NotFoundException();
   return c.deliveryQuote?quoteView(c.deliveryQuote,role==='ADMIN',checkoutStatus(c,new Date()),c.expiresAt):{checkoutId:id,status:checkoutStatus(c,new Date()),expiresAt:c.expiresAt,fee:null,totalAmount:null,paymentEnabled:false};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
