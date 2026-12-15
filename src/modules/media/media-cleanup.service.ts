import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from './storage.service';
@Injectable()
export class MediaCleanupService{
 constructor(private readonly db:PrismaService,private readonly storage:StorageService){}
 async sweep(){
  if(!this.storage.enabled())return 0;
  const cutoff=new Date(Date.now()-3600000);
  const candidates=await this.db.media.findMany({where:{OR:[{status:'PENDING',updatedAt:{lte:cutoff}},{status:'DELETING',updatedAt:{lte:new Date(Date.now()-60000)}}]},orderBy:{updatedAt:'asc'},take:20,select:{id:true,ownerId:true}});
  let cleaned=0;
  for(const c of candidates){
   const row=await this.db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'media:'+c.ownerId},0))`;
    const m=await tx.media.findFirst({where:{id:c.id,OR:[{status:'PENDING',updatedAt:{lte:cutoff}},{status:'DELETING',updatedAt:{lte:new Date(Date.now()-60000)}}]}});
    if(!m)return null;
    if(await tx.mediaBinding.count({where:{mediaId:m.id}})||await tx.productImage.count({where:{mediaId:m.id}})||await tx.kycRequest.count({where:{evidenceReference:m.id}})||await tx.kycDocument.count({where:{mediaId:m.id}})||await tx.businessDocument.count({where:{mediaId:m.id}})||await tx.mobileMoneyOperator.count({where:{logoId:m.id}}))return null;
    await tx.media.update({where:{id:m.id},data:{status:'DELETING',updatedAt:new Date()}});return m;
   });
   if(!row)continue;
   try{await this.storage.remove(row.bucket,row.key);await this.db.media.updateMany({where:{id:row.id,status:'DELETING'},data:{status:'DELETED'}});cleaned++;}
   catch{console.error('Media cleanup failed');}
  }
  return cleaned;
 }
}
