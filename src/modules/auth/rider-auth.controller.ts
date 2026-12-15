import { Body,Controller,Get,HttpCode,Post,Req,UseGuards,Header,ForbiddenException } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { RiderAuthService } from './rider-auth.service';
import { RiderPasswordDto,RiderTicketDto,ProvisionRiderDto } from './rider-auth.dto';
import { OtpDto,PhoneDto,RefreshDto } from './auth.dto';
import { AuthGuard,type AuthRequest } from './auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
@ApiTags('Rider authentication') @Controller('auth/rider')
export class RiderAuthController {
 constructor(private readonly rider:RiderAuthService,private readonly auth:AuthService){}
 private ip(req:Request){return req.ip??req.socket.remoteAddress??'unknown';}
 private requireRider(req:AuthRequest){if(req.identity.role!=='RIDER')throw new ForbiddenException();}
 @Post('activation/request') @HttpCode(202) @Header('Cache-Control','no-store') request(@Body() dto:PhoneDto,@Req() req:Request){return this.rider.request(dto.phone,'ACTIVATION',this.ip(req));}
 @Post('activation/verify') @HttpCode(200) @Header('Cache-Control','no-store') verify(@Body() dto:OtpDto,@Req() req:Request){return this.rider.verify(dto.phone,dto.otp,'ACTIVATION',this.ip(req));}
 @Post('activation/complete') @HttpCode(204) @Header('Cache-Control','no-store') async activate(@Body() dto:RiderTicketDto,@Req() req:Request){await this.rider.setPassword(dto,'ACTIVATION',this.ip(req));}
 @Post('login') @HttpCode(200) @Header('Cache-Control','no-store') login(@Body() dto:RiderPasswordDto,@Req() req:Request){return this.rider.login(dto.phone,dto.password,this.ip(req),req.get('user-agent'));}
 @Post('password/recovery/request') @HttpCode(202) @Header('Cache-Control','no-store') recover(@Body() dto:PhoneDto,@Req() req:Request){return this.rider.request(dto.phone,'RECOVERY',this.ip(req));}
 @Post('password/recovery/verify') @HttpCode(200) @Header('Cache-Control','no-store') verifyRecovery(@Body() dto:OtpDto,@Req() req:Request){return this.rider.verify(dto.phone,dto.otp,'RECOVERY',this.ip(req));}
 @Post('password/recovery/reset') @HttpCode(204) @Header('Cache-Control','no-store') async reset(@Body() dto:RiderTicketDto,@Req() req:Request){await this.rider.setPassword(dto,'RECOVERY',this.ip(req));}
 @Post('refresh') @HttpCode(200) @Header('Cache-Control','no-store') refresh(@Body() dto:RefreshDto,@Req() req:Request){return this.auth.refresh(dto.refreshToken,this.ip(req),'RIDER');}
 @Post('logout') @HttpCode(204) @ApiBearerAuth() @UseGuards(AuthGuard) async logout(@Req() req:AuthRequest){this.requireRider(req);await this.auth.logout(req.identity.sessionId,req.identity.userId);}
 @Get('me') @ApiBearerAuth() @UseGuards(AuthGuard) @Header('Cache-Control','no-store') me(@Req() req:AuthRequest){this.requireRider(req);return this.rider.me(req.identity.userId);}
}
@ApiTags('Administration — provisionnement Rider') @Controller('admin/riders') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard)
export class AdminRiderProvisionController {
 constructor(private readonly rider:RiderAuthService){}
 @Post('provision') @RequirePermission('riders.provision') @Header('Cache-Control','no-store') provision(@Body() dto:ProvisionRiderDto,@Req() req:AuthRequest){return this.rider.provision(req.identity.userId,dto);}
}
