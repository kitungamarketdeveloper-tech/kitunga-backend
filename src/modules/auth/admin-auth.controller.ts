import { Body,Controller,Get,HttpCode,Post,Req,UseGuards,Header,ForbiddenException } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { AdminAuthService } from './admin-auth.service';
import { AdminEmailDto,AdminCodeDto,AdminTicketDto,AdminActivationDto,AdminPasswordDto,AdminResetDto,AdminMfaDto,AdminMfaRecoveryDto,ProvisionAdminDto } from './admin-auth.dto';
import { RefreshDto } from './auth.dto';
import { AuthGuard,type AuthRequest } from './auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
@ApiTags('Admin authentication') @Controller('auth/admin')
export class AdminAuthController {
 constructor(private readonly admin:AdminAuthService,private readonly auth:AuthService){}
 private ip(req:Request){return req.ip??req.socket.remoteAddress??'unknown';}
 private requireAdmin(req:AuthRequest){if(req.identity.role!=='ADMIN')throw new ForbiddenException();}
 @Post('activation/request') @HttpCode(202) @Header('Cache-Control','no-store') request(@Body() dto:AdminEmailDto,@Req() req:Request){return this.admin.request(dto.email,'ACTIVATION',this.ip(req));}
 @Post('activation/verify') @HttpCode(200) @Header('Cache-Control','no-store') verify(@Body() dto:AdminCodeDto,@Req() req:Request){return this.admin.verify(dto.email,dto.code,'ACTIVATION',this.ip(req));}
 @Post('activation/mfa/setup') @HttpCode(200) @Header('Cache-Control','no-store') setup(@Body() dto:AdminTicketDto,@Req() req:Request){return this.admin.setup(dto,this.ip(req));}
 @Post('activation/complete') @HttpCode(200) @Header('Cache-Control','no-store') activate(@Body() dto:AdminActivationDto,@Req() req:Request){return this.admin.activate(dto,this.ip(req));}
 @Post('login') @HttpCode(200) @Header('Cache-Control','no-store') login(@Body() dto:AdminPasswordDto,@Req() req:Request){return this.admin.login(dto.email,dto.password,this.ip(req),req.get('user-agent'));}
 @Post('mfa/verify') @HttpCode(200) @Header('Cache-Control','no-store') mfa(@Body() dto:AdminMfaDto,@Req() req:Request){return this.admin.mfa(dto,this.ip(req),req.get('user-agent'));}
 @Post('mfa/recovery') @HttpCode(200) @Header('Cache-Control','no-store') recoverMfa(@Body() dto:AdminMfaRecoveryDto,@Req() req:Request){return this.admin.recoverMfa(dto,this.ip(req));}
 @Post('password/recovery/request') @HttpCode(202) @Header('Cache-Control','no-store') recover(@Body() dto:AdminEmailDto,@Req() req:Request){return this.admin.request(dto.email,'RECOVERY',this.ip(req));}
 @Post('password/recovery/verify') @HttpCode(200) @Header('Cache-Control','no-store') verifyRecovery(@Body() dto:AdminCodeDto,@Req() req:Request){return this.admin.verify(dto.email,dto.code,'RECOVERY',this.ip(req));}
 @Post('password/recovery/reset') @HttpCode(204) @Header('Cache-Control','no-store') async reset(@Body() dto:AdminResetDto,@Req() req:Request){await this.admin.reset(dto,this.ip(req));}
 @Post('refresh') @HttpCode(200) @Header('Cache-Control','no-store') refresh(@Body() dto:RefreshDto,@Req() req:Request){return this.auth.refresh(dto.refreshToken,this.ip(req),'ADMIN');}
 @Post('logout') @HttpCode(204) @ApiBearerAuth() @UseGuards(AuthGuard) async logout(@Req() req:AuthRequest){this.requireAdmin(req);await this.auth.logout(req.identity.sessionId,req.identity.userId);}
 @Get('me') @ApiBearerAuth() @UseGuards(AuthGuard) @Header('Cache-Control','no-store') me(@Req() req:AuthRequest){this.requireAdmin(req);return this.admin.me(req.identity.userId);}
}
@ApiTags('Administration — comptes') @Controller('admin/accounts') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard)
export class AdminProvisionController {
 constructor(private readonly admin:AdminAuthService){}
 @Post('provision') @RequirePermission('users.manage') @Header('Cache-Control','no-store') provision(@Body() dto:ProvisionAdminDto,@Req() req:AuthRequest){return this.admin.provision(req.identity.userId,dto);}
}
