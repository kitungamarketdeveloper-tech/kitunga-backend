import { Controller,Get,Post,Query,Req,UseGuards,Header,HttpCode } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { BusinessQueueDto } from './business.dto';
import { BusinessService } from './business.service';
@ApiTags('Compte professionnel') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/business')
export class BusinessController{
 constructor(private readonly svc:BusinessService){}
 @Get() @Header('Cache-Control','no-store') status(@Req() r:AuthRequest){return this.svc.status(r.identity.userId);}
 @Post('submit') @HttpCode(200) @Header('Cache-Control','no-store') submit(@Req() r:AuthRequest){return this.svc.submit(r.identity.userId);}
}
@ApiTags('Administration — dossiers professionnels') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/business-accounts')
export class AdminBusinessController{
 constructor(private readonly svc:BusinessService){}
 @Get() @RequirePermission('pricing.approve') @Header('Cache-Control','no-store') queue(@Query() q:BusinessQueueDto){return this.svc.queue(q);}
}
