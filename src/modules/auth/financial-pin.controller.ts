import { Body,Controller,Get,Post,Req,UseGuards,Header,HttpCode } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from './auth.guard';
import { FinancialPinService } from './financial-pin.service';
import { FinancialRequestDto,FinancialConfirmDto,FinancialChangeDto,FinancialAuthorizeDto } from './financial-pin.dto';
@ApiTags('Farmer financial security') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/financial-pin')
export class FinancialPinController {
 constructor(private readonly svc:FinancialPinService){}
 private ip(req:AuthRequest){return req.ip??req.socket.remoteAddress??'unknown';}
 @Get() @Header('Cache-Control','no-store') status(@Req() req:AuthRequest){return this.svc.status(req.identity);}
 @Post('verification/request') @HttpCode(202) @Header('Cache-Control','no-store') request(@Body() dto:FinancialRequestDto,@Req() req:AuthRequest){return this.svc.request(req.identity,dto,this.ip(req));}
 @Post('verification/confirm') @HttpCode(204) @Header('Cache-Control','no-store') async confirm(@Body() dto:FinancialConfirmDto,@Req() req:AuthRequest){await this.svc.confirm(req.identity,dto,this.ip(req));}
 @Post('change') @HttpCode(204) @Header('Cache-Control','no-store') async change(@Body() dto:FinancialChangeDto,@Req() req:AuthRequest){await this.svc.change(req.identity,dto,this.ip(req));}
 @Post('authorize') @HttpCode(200) @Header('Cache-Control','no-store') authorize(@Body() dto:FinancialAuthorizeDto,@Req() req:AuthRequest){return this.svc.authorize(req.identity,dto,this.ip(req));}
}
