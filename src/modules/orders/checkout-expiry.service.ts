import { ConflictException,Injectable,NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { OPEN_CHECKOUT_STATES } from './checkout.policy';
import { InventoryService } from '../inventory/inventory.service';
@Injectable()
export class CheckoutExpiryService{
 constructor(private readonly db:PrismaService,private readonly inventory:InventoryService){}
 async lock(tx:Prisma.TransactionClient){await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;}
 async closeInTransaction(tx:Prisma.TransactionClient,id:string,requested:'CANCELLED'|'EXPIRED',actorId?:string){
  await this.lock(tx);
  const row=await tx.checkout.findUnique({where:{id},include:{holds:{include:{reservation:true}}}});
  if(!row)throw new NotFoundException();
  if(actorId&&row.customerId!==actorId)throw new NotFoundException();
  if(!OPEN_CHECKOUT_STATES.includes(row.status))return row.status;
  const now=new Date(),elapsed=row.expiresAt<=now;
  if(requested==='EXPIRED'&&!elapsed)throw new ConflictException('Checkout non expiré');
  const status=elapsed?'EXPIRED':requested;
  for(const h of [...row.holds].sort((a,b)=>a.reservation.productId.localeCompare(b.reservation.productId))){
   const r=h.reservation;
   if(r.status==='ACTIVE')await this.inventory.settleInTransaction(tx,r.reference,status==='EXPIRED'?'EXPIRE':'RELEASE');
   else if(!['RELEASED','EXPIRED'].includes(r.status))throw new ConflictException('Réservation incohérente');
  }
  await tx.checkout.update({where:{id},data:{status,closedAt:now}});
  await tx.accessAudit.create({data:{actorId:actorId??'SYSTEM',targetId:row.customerId,action:'CHECKOUT_'+status,details:{checkoutId:id,reference:row.reference}}});
  return status;
 }
 async expireBatch(){
  const rows=await this.db.checkout.findMany({where:{status:{in:OPEN_CHECKOUT_STATES},expiresAt:{lte:new Date()}},orderBy:[{expiresAt:'asc'},{id:'asc'}],take:100,select:{id:true}});
  for(const r of rows){try{await this.db.$transaction(tx=>this.closeInTransaction(tx,r.id,'EXPIRED'));}catch{console.error('Checkout expiry failed');}}
 }
}
