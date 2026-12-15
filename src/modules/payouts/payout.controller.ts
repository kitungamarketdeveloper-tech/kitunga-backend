import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Patch,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiTags,ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { IsIn,IsInt,IsOptional,Min,Max } from 'class-validator';
import { Type } from 'class-transformer';
import { PayoutService } from './payout.service';
import { PayoutRequestDto,PayoutConfirmDto,DestinationReviewDto,OperatorDto } from './payout.dto';
class DestinationQueueDto{
 @IsOptional() @IsIn(['PENDING','VERIFIED','REJECTED','REVOKED']) status='PENDING';
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}
@ApiTags('Mobile Money') @Controller('payment/operators')
export class PublicOperatorController{
 constructor(private readonly svc:PayoutService){}
 @Get() @Header('Cache-Control','no-store') list(){return this.svc.operators();}
}
@ApiTags('Administration Mobile Money') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/payment/operators') @RequirePermission('payment.operators.manage')
export class AdminOperatorController{
 constructor(private readonly svc:PayoutService){}
 @Get() @Header('Cache-Control','no-store') list(){return this.svc.operators(true);}
 @Patch(':code') update(@Req() r:AuthRequest,@Param('code') code:string,@Body() dto:OperatorDto){return this.svc.operator(r.identity,code,dto);}
}
@ApiTags('Destinations de retrait Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/payout-destinations')
export class PayoutController{
 constructor(private readonly svc:PayoutService){}
 private ip(r:AuthRequest){return r.ip??r.socket.remoteAddress??'unknown';}
 @Get() @Header('Cache-Control','no-store') own(@Req() r:AuthRequest){return this.svc.own(r.identity);}
 @Post('verification/request') @Header('Cache-Control','no-store') request(@Req() r:AuthRequest,@Body() dto:PayoutRequestDto){return this.svc.request(r.identity,dto,this.ip(r));}
 @Post('verification/confirm') @Header('Cache-Control','no-store') confirm(@Req() r:AuthRequest,@Body() dto:PayoutConfirmDto){return this.svc.confirm(r.identity,dto,this.ip(r));}
}
@ApiTags('Revue des destinations') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('payouts.destination.review') @Controller('admin/payout-destinations')
export class AdminPayoutController{
 constructor(private readonly svc:PayoutService){}
 @Get() @Header('Cache-Control','no-store') queue(@Query() q:DestinationQueueDto){return this.svc.queue(q.status,q.page,q.limit);}
 @Patch(':id/review') @Header('Cache-Control','no-store') review(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:DestinationReviewDto){return this.svc.review(r.identity.userId,id,dto);}
}
