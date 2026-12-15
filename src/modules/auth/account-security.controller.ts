import { Body,Controller,Post,Req,UseGuards,Header,HttpCode } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from './auth.guard';
import { AccountSecurityService } from './account-security.service';
import { RequestPhoneChangeDto,ConfirmPhoneChangeDto,ChangeCredentialDto } from './account-security.dto';
@ApiTags('Account security') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('auth/account')
export class AccountSecurityController {
 constructor(private readonly security:AccountSecurityService){}
 private ip(req:AuthRequest){return req.ip??req.socket.remoteAddress??'unknown';}
 @Post('phone/change/request') @HttpCode(202) @Header('Cache-Control','no-store') request(@Body() dto:RequestPhoneChangeDto,@Req() req:AuthRequest){return this.security.requestPhone(req.identity,dto,this.ip(req));}
 @Post('phone/change/confirm') @HttpCode(204) @Header('Cache-Control','no-store') async confirm(@Body() dto:ConfirmPhoneChangeDto,@Req() req:AuthRequest){await this.security.confirmPhone(req.identity,dto,this.ip(req));}
 @Post('credential/change') @HttpCode(204) @Header('Cache-Control','no-store') async change(@Body() dto:ChangeCredentialDto,@Req() req:AuthRequest){await this.security.changeCredential(req.identity,dto,this.ip(req));}
}
