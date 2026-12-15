import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can, type Permission } from './permissions';
export const RequirePermission=(permission:Permission)=>SetMetadata('kitunga.permission',permission);
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector:Reflector,private readonly db:PrismaService){}
  async canActivate(ctx:ExecutionContext){
    const permission=this.reflector.getAllAndOverride<Permission>('kitunga.permission',[ctx.getHandler(),ctx.getClass()]);
    const req=ctx.switchToHttp().getRequest<AuthRequest>();
    const user=await this.db.user.findUnique({where:{id:req.identity.userId},include:{permissions:true}});
    if(!permission||!user||!can(user,permission)) throw new ForbiddenException();
    return true;
  }
}
