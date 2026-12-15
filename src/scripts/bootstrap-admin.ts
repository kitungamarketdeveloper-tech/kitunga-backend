import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
async function main(){
  const phone=process.env.BOOTSTRAP_ADMIN_PHONE;
  if(!phone||!/^\+243[0-9]{9}$/.test(phone))throw new Error('BOOTSTRAP_ADMIN_PHONE must be an enrolled +243 number');
  const db=new PrismaClient();
  try{await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
    if(await tx.user.count({where:{superAdmin:true}}))throw new Error('Super administrator already exists');
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+phone},0))`;
    const user=await tx.user.findUnique({where:{phone}});
    if(!user||!user.active)throw new Error('Enroll and activate the account first');
    await tx.userPermission.deleteMany({where:{userId:user.id}});
    await tx.pinRecovery.deleteMany({where:{userId:user.id}});
    await tx.user.update({where:{id:user.id},data:{role:'ADMIN',superAdmin:true}});
    await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
    await tx.accessAudit.create({data:{actorId:'SYSTEM_BOOTSTRAP',targetId:user.id,action:'SUPER_ADMIN_BOOTSTRAP',details:{reason:'Initial operator provisioning'}}});
  });console.log('Super administrator provisioned; Admin authentication is pending step 07');}finally{await db.$disconnect();}
}
main().catch((error:unknown)=>{console.error(error instanceof Error?error.message:'Bootstrap failed');process.exitCode=1;});
