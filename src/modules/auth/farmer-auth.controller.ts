import { Body, Controller, Get, HttpCode, Post, Req, UseGuards, Header, ForbiddenException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { FarmerAuthService } from './farmer-auth.service';
import { FarmerEnrollDto, FarmerPasswordDto, FarmerTicketDto } from './farmer-auth.dto';
import { OtpDto, PhoneDto, RefreshDto } from './auth.dto';
import { AuthGuard, type AuthRequest } from './auth.guard';
@ApiTags('Farmer authentication')
@Controller('auth/farmer')
export class FarmerAuthController {
 constructor(private readonly farmer:FarmerAuthService,private readonly auth:AuthService){}
 private ip(req:Request){return req.ip??req.socket.remoteAddress??'unknown';}
 private requireFarmer(req:AuthRequest){if(req.identity.role!=='FARMER')throw new ForbiddenException();}
 @Header('Cache-Control','no-store') @Post('otp/request') @HttpCode(202) request(@Body() dto:PhoneDto,@Req() req:Request){return this.farmer.request(dto.phone,'ENROLL',this.ip(req));}
 @Header('Cache-Control','no-store') @Post('otp/verify') @HttpCode(200) verify(@Body() dto:OtpDto,@Req() req:Request){return this.farmer.verify(dto.phone,dto.otp,'ENROLL',this.ip(req));}
 @Header('Cache-Control','no-store') @Post('enroll') enroll(@Body() dto:FarmerEnrollDto,@Req() req:Request){return this.farmer.enroll(dto,this.ip(req),req.get('user-agent'));}
 @Header('Cache-Control','no-store') @Post('login') @HttpCode(200) login(@Body() dto:FarmerPasswordDto,@Req() req:Request){return this.farmer.login(dto.phone,dto.password,this.ip(req),req.get('user-agent'));}
 @Header('Cache-Control','no-store') @Post('password/recovery/request') @HttpCode(202) recover(@Body() dto:PhoneDto,@Req() req:Request){return this.farmer.request(dto.phone,'RECOVERY',this.ip(req));}
 @Header('Cache-Control','no-store') @Post('password/recovery/verify') @HttpCode(200) verifyRecovery(@Body() dto:OtpDto,@Req() req:Request){return this.farmer.verify(dto.phone,dto.otp,'RECOVERY',this.ip(req));}
 @Header('Cache-Control','no-store') @Post('password/recovery/reset') @HttpCode(204) async reset(@Body() dto:FarmerTicketDto,@Req() req:Request){await this.farmer.reset(dto,this.ip(req));}
 @Header('Cache-Control','no-store') @Post('refresh') @HttpCode(200) refresh(@Body() dto:RefreshDto,@Req() req:Request){return this.auth.refresh(dto.refreshToken,this.ip(req),'FARMER');}
 @Header('Cache-Control','no-store') @Post('logout') @HttpCode(204) @ApiBearerAuth() @UseGuards(AuthGuard) async logout(@Req() req:AuthRequest){this.requireFarmer(req);await this.auth.logout(req.identity.sessionId,req.identity.userId);}
 @Header('Cache-Control','no-store') @Get('me') @ApiBearerAuth() @UseGuards(AuthGuard) me(@Req() req:AuthRequest){this.requireFarmer(req);return this.farmer.me(req.identity.userId);}
}
