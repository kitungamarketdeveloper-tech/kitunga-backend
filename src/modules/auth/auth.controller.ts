import { Body, Controller, Get, HttpCode, Post, Req, UseGuards, Header, ForbiddenException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { EnrollDto, OtpDto, PhoneDto, PinDto, RefreshDto, ResetPinDto } from './auth.dto';
import { AuthGuard, type AuthRequest } from './auth.guard';
@ApiTags('Authentication')
@Controller(['auth','auth/market'])
export class AuthController {
  constructor(private readonly auth:AuthService){}
  private ip(req:Request){return req.ip??req.socket.remoteAddress??'unknown';}
  @Post('otp/request') @HttpCode(202) @Header('Cache-Control','no-store') request(@Body() dto:PhoneDto,@Req() req:Request){return this.auth.requestOtp(dto.phone,this.ip(req));}
  @Post('otp/verify') @HttpCode(200) @Header('Cache-Control','no-store') verify(@Body() dto:OtpDto,@Req() req:Request){return this.auth.verifyOtp(dto.phone,dto.otp,this.ip(req));}
  @Post('enroll') @Header('Cache-Control','no-store') enroll(@Body() dto:EnrollDto,@Req() req:Request){return this.auth.enroll(dto.phone,dto.pin,dto.ticket,this.ip(req),dto.displayName,req.get('user-agent'));}
  @Post('login') @HttpCode(200) @Header('Cache-Control','no-store') login(@Body() dto:PinDto,@Req() req:Request){return this.auth.login(dto.phone,dto.pin,this.ip(req),req.get('user-agent'));}
  @Post('pin/recovery/request') @HttpCode(202) @Header('Cache-Control','no-store') recover(@Body() dto:PhoneDto,@Req() req:Request){return this.auth.requestPinRecovery(dto.phone,this.ip(req));}
  @Post('pin/recovery/verify') @HttpCode(200) @Header('Cache-Control','no-store') verifyRecovery(@Body() dto:OtpDto,@Req() req:Request){return this.auth.verifyPinRecovery(dto.phone,dto.otp,this.ip(req));}
  @Post('pin/recovery/reset') @HttpCode(204) @Header('Cache-Control','no-store') async reset(@Body() dto:ResetPinDto,@Req() req:Request){await this.auth.resetPin(dto.phone,dto.pin,dto.ticket,this.ip(req));}
  @Post('refresh') @HttpCode(200) @Header('Cache-Control','no-store') refresh(@Body() dto:RefreshDto,@Req() req:Request){return this.auth.refresh(dto.refreshToken,this.ip(req));}
  @Post('logout') @HttpCode(204) @ApiBearerAuth() @UseGuards(AuthGuard) async logout(@Req() req:AuthRequest){if(req.identity.role!=='CUSTOMER')throw new ForbiddenException();await this.auth.logout(req.identity.sessionId,req.identity.userId);}
  @Get('me') @ApiBearerAuth() @UseGuards(AuthGuard) @Header('Cache-Control','no-store') me(@Req() req:AuthRequest){if(req.identity.role!=='CUSTOMER')throw new ForbiddenException();return {id:req.identity.userId,phone:req.identity.phone,role:req.identity.role};}
}
