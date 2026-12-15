import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { newSecret } from '../modules/auth/auth.crypto';
import { normalizeEmail } from '../modules/auth/admin-auth.policy';
import { isEmail } from 'class-validator';
async function main(){
 const phone=process.env.BOOTSTRAP_ADMIN_PHONE??'',email=normalizeEmail(process.env.BOOTSTRAP_ADMIN_EMAIL??''),firstName=(process.env.BOOTSTRAP_ADMIN_FIRST_NAME??'').trim(),lastName=(process.env.BOOTSTRAP_ADMIN_LAST_NAME??'').trim();
 if(!/^\+243[1-9]\d{8}$/.test(phone)||!isEmail(email)||email.length>254||!firstName||!lastName||firstName.length>100||lastName.length>100)throw new Error('Invalid bootstrap identity; set BOOTSTRAP_ADMIN_PHONE, EMAIL, FIRST_NAME, LAST_NAME');
 const db=new PrismaClient(),pinHash=await argon2.hash(newSecret(),{type:argon2.argon2id});
 try{await db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+phone},0))`;
  const prior=await tx.user.findFirst({where:{superAdmin:true},include:{adminIdentity:true}});
  if(prior&&(prior.phone!==phone||prior.adminIdentity||!prior.active||prior.role!=='ADMIN'))throw new Error('Super administrator already exists');
  const existing=await tx.user.findUnique({where:{phone}});
  if(existing&&existing.id!==prior?.id)throw new Error('Phone already assigned to another account');
  if(await tx.adminIdentity.findUnique({where:{email}}))throw new Error('Email already assigned');
  const user=prior??await tx.user.create({data:{phone,pinHash,role:'ADMIN',superAdmin:true}});
  await tx.user.update({where:{id:user.id},data:{passwordHash:null,pinHash}});
  await tx.adminIdentity.create({data:{userId:user.id,email,firstName,lastName}});
  await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
  await tx.accessAudit.create({data:{actorId:'SYSTEM_BOOTSTRAP',targetId:user.id,action:'SUPER_ADMIN_BOOTSTRAP',details:{reason:'Initial operator provisioning'}}});
 });console.log('Super administrator provisioned; complete email activation and TOTP enrollment.');}finally{await db.$disconnect();}
}
main().catch(()=>{console.error('Bootstrap failed; verify configuration and existing administrator.');process.exitCode=1;});
