import { ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { geographyView,type OrderGeoRow } from './order-geography.policy';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
@Injectable()
export class OrderGeographyService{
 constructor(private readonly db:PrismaService){}
 // Internal helper for future delivery quotation and assignment. Caller must
 // authorize access and use the same transaction as the commercial decision.
 async factsInTransaction(tx:Tx,checkoutId:string){
  return tx.$queryRaw<OrderGeoRow[]>`SELECT "orderId","checkoutId","farmerId","reference","pickupReady","deliveryReady","distanceMeters"
   FROM "kitunga_order_geo" WHERE "checkoutId"=${checkoutId} ORDER BY "reference" ASC`;
 }
 async get(i:Identity,id:string,role:'CUSTOMER'|'ADMIN'){
  if(i.role!==role)throw new ForbiddenException();
  return this.db.$transaction(async tx=>{
   const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
   if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==role)throw new UnauthorizedException();
   if(role==='ADMIN'&&(!s.mfaVerifiedAt||!can(s.user,'orders.read')))throw new ForbiddenException();
   const row=await tx.checkout.findFirst({where:{id,...(role==='CUSTOMER'?{customerId:i.userId}:{})},select:{id:true,reference:true,status:true,expiresAt:true}});
   if(!row)throw new NotFoundException();
   const facts=await this.factsInTransaction(tx,id);
   // Buyer sees readiness but never exact private pickup distances or coordinates.
   return {checkoutId:id,reference:row.reference,...geographyView(facts,role==='ADMIN')};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
