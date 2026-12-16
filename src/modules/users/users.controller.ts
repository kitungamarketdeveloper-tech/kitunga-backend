import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards, Header, HttpCode } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { PERMISSIONS, ROLES } from '../roles/permissions';
import { ListUsersDto, PermissionsDto, ReasonDto, RoleDto, StatusDto, SessionQueryDto, LoginEventQueryDto } from './users.dto';
import { UsersService } from './users.service';
@ApiTags('Administration des utilisateurs') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/users')
export class UsersController {
  constructor(private readonly users:UsersService){}
  @Get() @Header('Cache-Control','no-store') @RequirePermission('users.read') list(@Query() q:ListUsersDto){return this.users.list(q);}
  @Get('access-catalog') @Header('Cache-Control','no-store') @RequirePermission('users.read') catalog(){return {roles:ROLES,permissions:PERMISSIONS};}
  @Get(':id') @Header('Cache-Control','no-store') @RequirePermission('users.read') get(@Param('id',ParseUUIDPipe) id:string){return this.users.get(id);}
  @Get(':id/sessions') @Header('Cache-Control','no-store') @RequirePermission('sessions.read') sessions(@Param('id',ParseUUIDPipe) id:string,@Query() q:SessionQueryDto){return this.users.sessions(id,q);}
  @Get(':id/audit') @Header('Cache-Control','no-store') @RequirePermission('audit.read') audit(@Param('id',ParseUUIDPipe) id:string){return this.users.audit(id);}
  @Patch(':id/status') @Header('Cache-Control','no-store') @RequirePermission('users.manage') status(@Param('id',ParseUUIDPipe) id:string,@Body() dto:StatusDto,@Req() req:AuthRequest){return this.users.status(req.identity.userId,id,dto.active,dto.reason);}
  @Patch(':id/role') @Header('Cache-Control','no-store') @RequirePermission('users.manage') role(@Param('id',ParseUUIDPipe) id:string,@Body() dto:RoleDto,@Req() req:AuthRequest){return this.users.role(req.identity.userId,id,dto.role,dto.reason);}
  @Patch(':id/permissions') @Header('Cache-Control','no-store') @RequirePermission('users.manage') permissions(@Param('id',ParseUUIDPipe) id:string,@Body() dto:PermissionsDto,@Req() req:AuthRequest){return this.users.permissions(req.identity.userId,id,dto.permissions,dto.reason);}
  @Post(':id/sessions/:sessionId/revoke') @HttpCode(200) @Header('Cache-Control','no-store') @RequirePermission('sessions.revoke') revokeOne(@Param('id',ParseUUIDPipe) id:string,@Param('sessionId',ParseUUIDPipe) sessionId:string,@Body() dto:ReasonDto,@Req() req:AuthRequest){return this.users.revokeSession(req.identity.userId,id,sessionId,dto.reason);}
  @Post(':id/sessions/revoke') @HttpCode(200) @Header('Cache-Control','no-store') @RequirePermission('sessions.revoke') revoke(@Param('id',ParseUUIDPipe) id:string,@Body() dto:ReasonDto,@Req() req:AuthRequest){return this.users.revokeSessions(req.identity.userId,id,dto.reason);}
}

@ApiTags('Sessions personnelles') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('auth/sessions')
export class OwnSessionsController {
 constructor(private readonly users:UsersService){}
 @Get() @Header('Cache-Control','no-store') list(@Req() req:AuthRequest,@Query() q:SessionQueryDto){return this.users.sessions(req.identity.userId,q,req.identity.sessionId);}
 @Post('revoke-others') @HttpCode(204) async revokeOthers(@Req() req:AuthRequest){await this.users.revokeOwn(req.identity);}
 @Post(':id/revoke') @HttpCode(204) async revoke(@Param('id',ParseUUIDPipe) id:string,@Req() req:AuthRequest){await this.users.revokeOwn(req.identity,id);}
}
@ApiTags('Registre de sécurité') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/security')
export class SecurityRegistryController {
 constructor(private readonly users:UsersService){}
 @Get('access-matrix') @Header('Cache-Control','no-store') @RequirePermission('users.read')
 matrix(@Req() req:AuthRequest){return this.users.matrix(req.identity);}
 @Get('sessions') @Header('Cache-Control','no-store') @RequirePermission('security.read')
 sessions(@Req() req:AuthRequest,@Query() q:SessionQueryDto){return this.users.adminSessions(req.identity,q);}
 @Get('login-events') @Header('Cache-Control','no-store') @RequirePermission('security.read') list(@Query() q:LoginEventQueryDto){return this.users.loginEvents(q);}
}
