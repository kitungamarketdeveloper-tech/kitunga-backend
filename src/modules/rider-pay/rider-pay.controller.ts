import { Body,Controller,Get,Post,Put,Param,ParseUUIDPipe,Query,Req,UseGuards } from '@nestjs/common';
import { IsIn,IsString,Matches,IsInt,Min,Max } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { RiderPayService } from './rider-pay.service';
class RuleDto{@IsIn(['USD','CDF']) currency!:string;@IsString() @Matches(/^[1-9][0-9]{0,15}$/) amount!:string;}
class PageDto{@Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;@Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;}
@Controller('admin/rider-pay') @UseGuards(AuthGuard,PermissionsGuard)
export class AdminRiderPayController{
 constructor(private svc:RiderPayService){}
 @Put('rules') @RequirePermission('rider.pay.manage') save(@Req() r:AuthRequest,@Body() d:RuleDto){return this.svc.save(r.identity,d.currency,d.amount);}
 @Get('rules') @RequirePermission('rider.pay.read') rules(@Req() r:AuthRequest){return this.svc.rules(r.identity);}
 @Post('missions/:id/accrue') @RequirePermission('rider.pay.manage') accrue(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.accrue(r.identity,id);}
 @Get('earnings') @RequirePermission('rider.pay.read') list(@Req() r:AuthRequest,@Query() q:PageDto){return this.svc.list(r.identity,q.page,q.limit);}
}
@Controller('riders/me/earnings') @UseGuards(AuthGuard)
export class RiderEarningsController{
 constructor(private svc:RiderPayService){}
 @Get() list(@Req() r:AuthRequest,@Query() q:PageDto){return this.svc.list(r.identity,q.page,q.limit);}
}
