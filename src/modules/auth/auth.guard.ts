import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../database/prisma.service';
import type { Request } from 'express';
import { activityDue } from './session.policy';
export type AuthRequest = Request & { identity: { userId:string; sessionId:string; role:string; phone:string } };
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt:JwtService,private readonly db:PrismaService){}
  async canActivate(context:ExecutionContext){
    const req=context.switchToHttp().getRequest<AuthRequest>();
    const match=/^Bearer ([^ ]+)$/.exec(req.headers.authorization??'');
    if(!match) throw new UnauthorizedException();
    let claims:{sub:string;sid:string};
    try{claims=await this.jwt.verifyAsync(match[1]); if(typeof claims.sub!=='string'||typeof claims.sid!=='string') throw new Error();}catch{throw new UnauthorizedException();}
    const session=await this.db.session.findUnique({where:{id:claims.sid},include:{user:true}});
    if(!session||session.userId!==claims.sub||session.revokedAt||session.expiresAt<=new Date()||!session.user.active||(session.user.role==='ADMIN'&&!session.mfaVerifiedAt)) throw new UnauthorizedException();
    const now=new Date();
    if(session.lastSeenAt!==undefined&&activityDue(session.lastSeenAt,now))await this.db.session.updateMany({where:{id:session.id,revokedAt:null,OR:[{lastSeenAt:null},{lastSeenAt:{lte:new Date(now.getTime()-60000)}}]},data:{lastSeenAt:now}});
    req.identity={userId:session.userId,sessionId:session.id,role:session.user.role,phone:session.user.phone};
    return true;
  }
}
