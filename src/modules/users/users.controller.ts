import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards, Header, HttpCode } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { PERMISSIONS, ROLES } from '../roles/permissions';
import { ListUsersDto, PermissionsDto, ReasonDto, RoleDto, StatusDto } from './users.dto';
import { UsersService } from './users.service';
@ApiTags('Administration des utilisateurs') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/users')
export class UsersController {
  constructor(private readonly users:UsersService){}
  @Get() @Header('Cache-Control','no-store') @RequirePermission('users.read') list(@Query() q:ListUsersDto){return this.users.list(q);}
  @Get('access-catalog') @Header('Cache-Control','no-store') @RequirePermission('users.read') catalog(){return {roles:ROLES,permissions:PERMISSIONS};}
  @Get(':id') @Header('Cache-Control','no-store') @RequirePermission('users.read') get(@Param('id',ParseUUIDPipe) id:string){return this.users.get(id);}
  @Get(':id/sessions') @Header('Cache-Control','no-store') @RequirePermission('users.read') sessions(@Param('id',ParseUUIDPipe) id:string){return this.users.sessions(id);}
  @Get(':id/audit') @Header('Cache-Control','no-store') @RequirePermission('audit.read') audit(@Param('id',ParseUUIDPipe) id:string){return this.users.audit(id);}
  @Patch(':id/status') @Header('Cache-Control','no-store') @RequirePermission('users.manage') status(@Param('id',ParseUUIDPipe) id:string,@Body() dto:StatusDto,@Req() req:AuthRequest){return this.users.status(req.identity.userId,id,dto.active,dto.reason);}
  @Patch(':id/role') @Header('Cache-Control','no-store') @RequirePermission('users.manage') role(@Param('id',ParseUUIDPipe) id:string,@Body() dto:RoleDto,@Req() req:AuthRequest){return this.users.role(req.identity.userId,id,dto.role,dto.reason);}
  @Patch(':id/permissions') @Header('Cache-Control','no-store') @RequirePermission('users.manage') permissions(@Param('id',ParseUUIDPipe) id:string,@Body() dto:PermissionsDto,@Req() req:AuthRequest){return this.users.permissions(req.identity.userId,id,dto.permissions,dto.reason);}
  @Post(':id/sessions/revoke') @HttpCode(200) @Header('Cache-Control','no-store') @RequirePermission('sessions.revoke') revoke(@Param('id',ParseUUIDPipe) id:string,@Body() dto:ReasonDto,@Req() req:AuthRequest){return this.users.revokeSessions(req.identity.userId,id,dto.reason);}
}
