import { Injectable,ForbiddenException,UnauthorizedException,ConflictException,NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { can } from '../roles/permissions';
import type { AuthRequest } from '../auth/auth.guard';
type I=AuthRequest['identity'];type Tx=Prisma.TransactionClient;
@Injectable()
export class ReviewsService{
 constructor(private db:PrismaService,private ledger:LedgerService){}
 private async auth(tx:Tx,i:I,admin=false,write=false){
 const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
 if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==i.role)throw new UnauthorizedException();
 if(admin?(i.role!=='ADMIN'||!s.mfaVerifiedAt||!can(s.user,write?'reviews.manage':'reviews.read')):i.role!=='CUSTOMER')throw new ForbiddenException();
 }
 async create(i:I,d:{orderId:string;targetKind:string;targetId:string;rating:number;comment:string}){
 return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i);
 const o=await tx.farmerOrder.findFirst({where:{id:d.orderId,checkout:{customerId:i.userId},missions:{some:{status:'DELIVERED',deliveryProof:{isNot:null}}}},include:{lines:true}});
 if(!o)throw new NotFoundException('Achat livré introuvable');
 if(d.targetKind==='FARMER'?o.farmerId!==d.targetId:d.targetKind!=='PRODUCT'||!o.lines.some(l=>l.productId===d.targetId))throw new ForbiddenException();
 const key={orderId:d.orderId,targetKind:d.targetKind,targetId:d.targetId};
 const old=await tx.verifiedReview.findUnique({where:{orderId_targetKind_targetId:key}});
 if(old){if(old.rating!==d.rating||old.comment!==d.comment.trim())throw new ConflictException('Avis déjà enregistré');return old;}
 return tx.verifiedReview.create({data:{...key,customerId:i.userId,rating:d.rating,comment:d.comment.trim()}});
 });}
 async publicList(kind:string,id:string,page:number,limit:number){return this.db.$transaction(async tx=>{
 const where={targetKind:kind,targetId:id,hidden:false};
 const [rows,stats]=await Promise.all([tx.verifiedReview.findMany({where,select:{id:true,rating:true,comment:true,createdAt:true},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit}),tx.verifiedReview.aggregate({where,_avg:{rating:true},_count:true})]);
 return {items:rows.map(x=>({...x,verifiedPurchase:true})),average:stats._avg.rating,total:stats._count,page,limit};
 },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}
 async adminList(i:I,page:number,limit:number){return this.db.$transaction(async tx=>{await this.auth(tx,i,true);const [items,total]=await Promise.all([tx.verifiedReview.findMany({orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit}),tx.verifiedReview.count()]);return {items,total,page,limit};});}
 async moderate(i:I,id:string,hidden:boolean,reason:string){return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.auth(tx,i,true,true);const old=await tx.verifiedReview.findUnique({where:{id}});if(!old)throw new NotFoundException();if(old.hidden===hidden)return old;await tx.reviewModeration.create({data:{reviewId:id,actorId:i.userId,hidden,reason:reason.trim()}});const saved=await tx.verifiedReview.update({where:{id},data:{hidden}});await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'REVIEW_MODERATED',details:{hidden}}});return saved;});}
}
