import { BadRequestException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { can } from '../roles/permissions';
import { StorageService } from './storage.service';
import type { AuthRequest } from '../auth/auth.guard';
import type { BannerMediaDto } from './media-binding.dto';
type Identity=AuthRequest['identity'];
type Kind='PROFILE'|'CATEGORY'|'BANNER';
const safe={id:true,kind:true,targetId:true,mediaId:true,title:true,position:true,active:true,audience:true,startsAt:true,endsAt:true,updatedAt:true} satisfies Prisma.MediaBindingSelect;
@Injectable()
export class MediaBindingService{
 constructor(private readonly db:PrismaService,private readonly storage:StorageService){}
 private async mutate<T>(i:Identity,fn:(tx:Prisma.TransactionClient)=>Promise<T>){
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'media:'+i.userId},0))`;
   await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+i.sessionId},0))`;
   return fn(tx);
  });
 }
 private async principal(tx:Prisma.TransactionClient,i:Identity,admin:boolean){
  const u=await tx.user.findUnique({where:{id:i.userId},include:{permissions:true}}),s=await tx.session.findUnique({where:{id:i.sessionId}});
  if(!u?.active||u.role!==i.role||!s||s.userId!==u.id||s.revokedAt||s.expiresAt<=new Date()||(u.role==='ADMIN'&&!s.mfaVerifiedAt)||(admin&&!can(u,'catalog.manage')))throw new ForbiddenException();
  return u;
 }
 private async file(tx:Prisma.TransactionClient,ownerId:string,id:string,purpose:Kind){
  const m=await tx.media.findFirst({where:{id,ownerId,purpose,status:'READY',mime:{in:['image/jpeg','image/png','image/webp']}}});
  if(!m)throw new BadRequestException('Image indisponible ou non autorisée');return m;
 }
 async bindProfile(i:Identity,mediaId:string){return this.mutate(i,async tx=>{
  await this.principal(tx,i,false);await this.file(tx,i.userId,mediaId,'PROFILE');
  return tx.mediaBinding.upsert({where:{kind_targetId:{kind:'PROFILE',targetId:i.userId}},create:{kind:'PROFILE',targetId:i.userId,mediaId},update:{mediaId},select:safe});
 });}
 async profile(i:Identity){
  const b=await this.db.mediaBinding.findUnique({where:{kind_targetId:{kind:'PROFILE',targetId:i.userId}},include:{media:true}});
  if(!b||b.media.ownerId!==i.userId||b.media.purpose!=='PROFILE'||b.media.status!=='READY')return {mediaId:null,url:null,expiresIn:null};
  return {mediaId:b.mediaId,url:await this.storage.url(b.media.bucket,b.media.key,true),expiresIn:60};
 }
 async bindCategory(i:Identity,id:string,mediaId:string){return this.mutate(i,async tx=>{
  await this.principal(tx,i,true);if(!await tx.category.findUnique({where:{id},select:{id:true}}))throw new NotFoundException();
  await this.file(tx,i.userId,mediaId,'CATEGORY');
  const b=await tx.mediaBinding.upsert({where:{kind_targetId:{kind:'CATEGORY',targetId:id}},create:{kind:'CATEGORY',targetId:id,mediaId},update:{mediaId},select:safe});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'CATEGORY_IMAGE_BOUND',details:{mediaId}}});return b;
 });}
 async bindBanner(i:Identity,id:string,dto:BannerMediaDto){return this.mutate(i,async tx=>{
  await this.principal(tx,i,true);await this.file(tx,i.userId,dto.mediaId,'BANNER');
  const startsAt=dto.startsAt?new Date(dto.startsAt):null,endsAt=dto.endsAt?new Date(dto.endsAt):null;
  if((startsAt&&!Number.isFinite(startsAt.getTime()))||(endsAt&&!Number.isFinite(endsAt.getTime()))||(startsAt&&endsAt&&startsAt>=endsAt))throw new BadRequestException('Période de publication invalide');
  const data={mediaId:dto.mediaId,title:dto.title??null,position:dto.position,active:dto.active,audience:dto.audience??'ALL',startsAt,endsAt};
  const b=await tx.mediaBinding.upsert({where:{kind_targetId:{kind:'BANNER',targetId:id}},create:{kind:'BANNER',targetId:id,...data},update:data,select:safe});
  await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'BANNER_SAVED',details:{mediaId:dto.mediaId,active:dto.active,position:dto.position,audience:data.audience,startsAt:startsAt?.toISOString()??null,endsAt:endsAt?.toISOString()??null}}});return b;
 });}
 async unbind(i:Identity,kind:Kind,id:string){return this.mutate(i,async tx=>{
  await this.principal(tx,i,kind!=='PROFILE');
  if(kind==='PROFILE'&&id!==i.userId)throw new ForbiddenException();
  const result=await tx.mediaBinding.deleteMany({where:{kind,targetId:id}});
  if(kind!=='PROFILE'&&result.count)await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'MEDIA_UNBOUND',details:{kind}}});
 });}
 async adminBanners(){return this.db.mediaBinding.findMany({where:{kind:'BANNER'},select:safe,orderBy:[{position:'asc'},{targetId:'asc'}],take:100});}
 async categoryImage(id:string){
  const c=await this.db.category.findFirst({where:{id,active:true,OR:[{parentId:null},{parent:{active:true}}]},select:{id:true}});
  if(!c)throw new NotFoundException();
  const b=await this.db.mediaBinding.findFirst({where:{kind:'CATEGORY',targetId:id,active:true,media:{purpose:'CATEGORY',status:'READY'}},include:{media:true}});
  if(!b)throw new NotFoundException();
  return {mediaId:b.mediaId,url:await this.storage.url(b.media.bucket,b.media.key,true),expiresIn:60};
 }
 async banners(segment='B2C'){
  const now=new Date();
  const rows=await this.db.mediaBinding.findMany({where:{kind:'BANNER',active:true,audience:{in:['ALL',segment]},AND:[{OR:[{startsAt:null},{startsAt:{lte:now}}]},{OR:[{endsAt:null},{endsAt:{gt:now}}]}],media:{purpose:'BANNER',status:'READY'}},include:{media:true},orderBy:[{position:'asc'},{targetId:'asc'}],take:20});
  return Promise.all(rows.map(async b=>({id:b.targetId,title:b.title,position:b.position,mediaId:b.mediaId,url:await this.storage.url(b.media.bucket,b.media.key,true),expiresIn:60})));
 }
}
