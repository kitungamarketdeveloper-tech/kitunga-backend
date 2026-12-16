import { accessMatrix, adminSessions } from './security-view';
import { publicDetails } from '../audit/audit.policy';
import { Injectable, ForbiddenException, NotFoundException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { newSecret } from '../auth/auth.crypto';
import { PrismaService } from '../../database/prisma.service';
import { can, type Permission, type Role } from '../roles/permissions';
import { SessionQueryDto,type ListUsersDto,type LoginEventQueryDto } from './users.dto';
import { accountStatus,sessionStatus } from '../auth/session.policy';
import type { AuthRequest } from '../auth/auth.guard';
const select={id:true,phone:true,role:true,active:true,superAdmin:true,createdAt:true,updatedAt:true,permissions:{select:{permission:true}},passwordHash:true,customerProfile:{select:{displayName:true,firstName:true,lastName:true,businessName:true,email:true}},farmerIdentity:{select:{firstName:true,lastName:true,farmName:true}},riderIdentity:{select:{firstName:true,lastName:true,employeeCode:true,activatedAt:true}},adminIdentity:{select:{firstName:true,lastName:true,email:true,activatedAt:true}},sessions:{where:{lastSeenAt:{not:null}},orderBy:{lastSeenAt:'desc'},take:1,select:{lastSeenAt:true}}} satisfies Prisma.UserSelect;
type DirectoryUser=Prisma.UserGetPayload<{select:typeof select}>;
function directory(row:DirectoryUser){const {passwordHash,sessions,...safe}=row;return {...safe,status:accountStatus(row),lastActivityAt:sessions[0]?.lastSeenAt??null};}
const sessionSelect={id:true,createdAt:true,lastSeenAt:true,originIp:true,userAgent:true,expiresAt:true,revokedAt:true,mfaVerifiedAt:true} satisfies Prisma.SessionSelect;
const loginSelect={id:true,userId:true,role:true,outcome:true,stage:true,originIp:true,userAgent:true,sessionId:true,createdAt:true} satisfies Prisma.LoginEventSelect;
const pending:Prisma.UserWhereInput={OR:[{role:'FARMER',passwordHash:null},{role:'RIDER',OR:[{passwordHash:null},{riderIdentity:{is:null}},{riderIdentity:{is:{activatedAt:null}}}]},{role:'ADMIN',OR:[{passwordHash:null},{adminIdentity:{is:null}},{adminIdentity:{is:{activatedAt:null}}}]}]};
@Injectable()
export class UsersService {
  constructor(private readonly db:PrismaService){}
  matrix(i:AuthRequest["identity"]){return accessMatrix(this.db,i);}
  adminSessions(i:AuthRequest["identity"],q:SessionQueryDto){return adminSessions(this.db,i,q);}
  async list(q:ListUsersDto){
    const s=q.search,contains=s?{contains:s,mode:'insensitive' as const}:undefined;
    const filters:Prisma.UserWhereInput[]=[];
    if(q.status==='SUSPENDED')filters.push({active:false});
    if(q.status==='ACTIVE')filters.push({active:true,NOT:pending});
    if(q.status==='PENDING_ACTIVATION')filters.push({active:true,...pending});
    if(contains)filters.push({OR:[{phone:{contains:s}},{customerProfile:{is:{OR:[{displayName:contains},{firstName:contains},{lastName:contains},{businessName:contains},{email:contains}]}}},{farmerIdentity:{is:{OR:[{firstName:contains},{lastName:contains},{farmName:contains}]}}},{riderIdentity:{is:{OR:[{firstName:contains},{lastName:contains},{employeeCode:contains}]}}},{adminIdentity:{is:{OR:[{firstName:contains},{lastName:contains},{email:contains}]}}}]});
    const where:Prisma.UserWhereInput={role:q.role,phone:q.phone?{contains:q.phone}:undefined,AND:filters};
    const [items,total]=await this.db.$transaction([this.db.user.findMany({where,select,orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.user.count({where})]);
    return {items:items.map(directory),total,page:q.page,limit:q.limit};
  }
  async get(id:string){const user=await this.db.user.findUnique({where:{id},select});if(!user)throw new NotFoundException();return directory(user);}
  async sessions(id:string,q:SessionQueryDto=new SessionQueryDto(),currentId?:string){
    if(!await this.db.user.findUnique({where:{id},select:{id:true}}))throw new NotFoundException();
    const now=new Date(),where:Prisma.SessionWhereInput={userId:id,...(q.status==='ACTIVE'?{revokedAt:null,expiresAt:{gt:now}}:q.status==='EXPIRED'?{revokedAt:null,expiresAt:{lte:now}}:q.status==='REVOKED'?{revokedAt:{not:null}}:{})};
    const [rows,total]=await this.db.$transaction([this.db.session.findMany({where,select:sessionSelect,orderBy:[{createdAt:{sort:'desc',nulls:'last'}},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.session.count({where})]);
    return {items:rows.map(row=>({...row,status:sessionStatus(row,now),...(currentId?{current:row.id===currentId}:{})})),total,page:q.page,limit:q.limit};
  }
  async loginEvents(q:LoginEventQueryDto){const where:Prisma.LoginEventWhereInput={role:q.role,outcome:q.outcome};const [items,total]=await this.db.$transaction([this.db.loginEvent.findMany({where,select:loginSelect,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),this.db.loginEvent.count({where})]);return {items,total,page:q.page,limit:q.limit};}
  async audit(id:string){await this.get(id);const events=await this.db.accessAudit.findMany({where:{targetId:id},orderBy:[{createdAt:'desc'},{id:'desc'}],take:100});return events.map(e=>({...e,details:publicDetails(e.action,e.details)}));}
  private async mutate(actorId:string,targetId:string,permission:Permission,reason:string,operation:(tx:Prisma.TransactionClient,target:Prisma.UserGetPayload<{include:{permissions:true}}>,actor:Prisma.UserGetPayload<{include:{permissions:true}}>)=>Promise<{action:string;details:Prisma.InputJsonObject}>){
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
      const actor=await tx.user.findUnique({where:{id:actorId},include:{permissions:true}});
      if(!actor||!can(actor,permission))throw new ForbiddenException();
      const target=await tx.user.findUnique({where:{id:targetId},include:{permissions:true}});
      if(!target)throw new NotFoundException();
      if(actorId===targetId||target.superAdmin)throw new ForbiddenException('Compte protégé');
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+target.phone},0))`;
      const result=await operation(tx,target,actor);
      await tx.accessAudit.create({data:{actorId,targetId,action:result.action,details:{...result.details,reason}}});
      return directory(await tx.user.findUniqueOrThrow({where:{id:targetId},select}));
    });
  }
  private async revoke(tx:Prisma.TransactionClient,id:string){await tx.payoutChallenge.deleteMany({where:{userId:id}});await tx.financialPinChallenge.deleteMany({where:{userId:id}});await tx.financialAuthorization.deleteMany({where:{userId:id,consumedAt:null}});await tx.session.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});}
  status(actor:string,id:string,active:boolean,reason:string){return this.mutate(actor,id,'users.manage',reason,async(tx,target,principal)=>{
    if(target.role==='ADMIN'&&!principal.superAdmin)throw new ForbiddenException();
    await tx.user.update({where:{id},data:{active}});if(!active){await tx.riderOperation.updateMany({where:{userId:id},data:{available:false,availabilityChangedAt:new Date(),lastLatitude:null,lastLongitude:null,lastAccuracy:null,locationObservedAt:null,locationReceivedAt:null}});await tx.businessPricingApproval.updateMany({where:{customerId:id,status:{in:['PENDING','APPROVED']}},data:{approved:false,status:'REVOKED',reason:'Compte suspendu'}});await tx.pinRecovery.deleteMany({where:{userId:id}});await tx.farmerChallenge.deleteMany({where:{phone:target.phone}});await tx.riderChallenge.deleteMany({where:{phone:target.phone}});await tx.adminChallenge.deleteMany({where:{userId:id}});await tx.phoneChange.deleteMany({where:{userId:id}});await this.revoke(tx,id);}
    return {action:'USER_STATUS',details:{before:target.active,after:active}};
  });}
  role(actor:string,id:string,role:Role,reason:string){return this.mutate(actor,id,'users.manage',reason,async(tx,target,principal)=>{
    if(!principal.superAdmin)throw new ForbiddenException();
    if(target.role===role)throw new ConflictException('Rôle inchangé');
    if(role==='ADMIN'||target.role==='ADMIN')throw new ForbiddenException('Les comptes Admin sont provisionnés séparément');
    if(role==='RIDER'||target.role==='RIDER')throw new ForbiddenException('Les comptes Rider sont provisionnés séparément ; utiliser la suspension pour désactiver un Rider');
    await tx.userPermission.deleteMany({where:{userId:id}});
    await tx.customerProfile.updateMany({where:{userId:id},data:{businessRevision:{increment:1}}});
    await tx.businessPricingApproval.updateMany({where:{customerId:id},data:{approved:false,status:'REVOKED',reason:'Rôle du compte modifié'}});
    await tx.partnerProfile.updateMany({where:{userId:id},data:{revision:{increment:1}}});
    await tx.kycRequest.updateMany({where:{userId:id,status:'PENDING'},data:{status:'SUPERSEDED'}});
    await tx.pinRecovery.deleteMany({where:{userId:id}});
    await tx.farmerChallenge.deleteMany({where:{phone:target.phone}});
    await tx.farmerLoginAttempt.deleteMany({where:{phone:target.phone}});
    await tx.phoneChange.deleteMany({where:{userId:id}});
    await tx.payoutDestination.updateMany({where:{userId:id,status:{in:['PENDING','VERIFIED']}},data:{status:'REVOKED',reason:'Rôle modifié'}});
    await tx.financialPin.deleteMany({where:{userId:id}});
    // A former Market PIN must not become usable again after a role round trip.
    await tx.user.update({where:{id},data:{role,passwordHash:null,pinHash:await argon2.hash(newSecret(),{type:argon2.argon2id})}});await this.revoke(tx,id);
    return {action:'USER_ROLE',details:{before:target.role,after:role}};
  });}
  permissions(actor:string,id:string,permissions:Permission[],reason:string){return this.mutate(actor,id,'users.manage',reason,async(tx,target,principal)=>{
    if(!principal.superAdmin||target.role!=='ADMIN')throw new ForbiddenException();
    await tx.userPermission.deleteMany({where:{userId:id}});
    if(permissions.length)await tx.userPermission.createMany({data:permissions.map(permission=>({userId:id,permission}))});
    await this.revoke(tx,id);
    return {action:'USER_PERMISSIONS',details:{before:target.permissions.map(p=>p.permission),after:permissions}};
  });}
  private async revokeOne(tx:Prisma.TransactionClient,userId:string,sessionId:string){
    const row=await tx.session.findFirst({where:{id:sessionId,userId},select:{id:true,revokedAt:true}});if(!row)throw new NotFoundException('Session introuvable');
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+sessionId},0))`;
    await tx.session.updateMany({where:{id:sessionId,userId,revokedAt:null},data:{revokedAt:new Date()}});
    await tx.financialAuthorization.deleteMany({where:{userId,sessionId,consumedAt:null}});
    await tx.financialPinChallenge.deleteMany({where:{userId,sessionId}});
    await tx.phoneChange.deleteMany({where:{userId,sessionId}});
  }
  revokeSession(actor:string,id:string,sessionId:string,reason:string){return this.mutate(actor,id,'sessions.revoke',reason,async(tx,target,principal)=>{
    if(target.role==='ADMIN'&&!principal.superAdmin)throw new ForbiddenException();
    await this.revokeOne(tx,id,sessionId);return {action:'SESSION_REVOKED',details:{sessionId}};
  });}
  async revokeOwn(identity:AuthRequest['identity'],sessionId?:string){
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'phone:'+identity.phone},0))`;
      for(const sid of [...new Set([identity.sessionId,...(sessionId?[sessionId]:[])])].sort())await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'session:'+sid},0))`;
      const user=await tx.user.findUnique({where:{id:identity.userId}}),current=await tx.session.findUnique({where:{id:identity.sessionId}});
      if(!user?.active||user.role!==identity.role||user.phone!==identity.phone||!current||current.userId!==user.id||current.revokedAt||current.expiresAt<=new Date()||(user.role==='ADMIN'&&!current.mfaVerifiedAt))throw new ForbiddenException();
      if(sessionId){await this.revokeOne(tx,user.id,sessionId);}else{
        await tx.session.updateMany({where:{userId:user.id,id:{not:identity.sessionId},revokedAt:null},data:{revokedAt:new Date()}});
        await tx.financialAuthorization.deleteMany({where:{userId:user.id,sessionId:{not:identity.sessionId},consumedAt:null}});
        await tx.financialPinChallenge.deleteMany({where:{userId:user.id,sessionId:{not:identity.sessionId}}});
        await tx.phoneChange.deleteMany({where:{userId:user.id,sessionId:{not:identity.sessionId}}});
      }
      await tx.accessAudit.create({data:{actorId:user.id,targetId:user.id,action:sessionId?'SELF_SESSION_REVOKED':'SELF_OTHER_SESSIONS_REVOKED',details:sessionId?{sessionId}:{keptSessionId:identity.sessionId}}});
    });
  }
  revokeSessions(actor:string,id:string,reason:string){return this.mutate(actor,id,'sessions.revoke',reason,async(tx,target,principal)=>{
    if(target.role==='ADMIN'&&!principal.superAdmin)throw new ForbiddenException();
    await this.revoke(tx,id);return {action:'SESSIONS_REVOKED',details:{}};
  });}
}
