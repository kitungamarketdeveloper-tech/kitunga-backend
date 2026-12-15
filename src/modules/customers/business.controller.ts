import { Body,Controller,Get,Post,Patch,Param,ParseUUIDPipe,Query,Req,UseGuards,Header,HttpCode } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { BusinessQueueDto,BusinessSubmitDto,BusinessDocumentReviewDto } from './business.dto';
import { BusinessService } from './business.service';
@ApiTags('Compte professionnel') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/business')
export class BusinessController{
 constructor(private readonly svc:BusinessService){}
 @Get() @Header('Cache-Control','no-store') status(@Req() r:AuthRequest){return this.svc.status(r.identity.userId);}
 @Post('submit') @HttpCode(200) @Header('Cache-Control','no-store') submit(@Req() r:AuthRequest,@Body() dto:BusinessSubmitDto){return this.svc.submit(r.identity.userId,dto);}
 @Get('history') @Header('Cache-Control','no-store') history(@Req() r:AuthRequest){return this.svc.history(r.identity.userId);}
}
@ApiTags('Administration — dossiers professionnels') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/business-accounts')
export class AdminBusinessController{
 constructor(private readonly svc:BusinessService){}
 @Get() @RequirePermission('pricing.approve') @Header('Cache-Control','no-store') queue(@Query() q:BusinessQueueDto){return this.svc.queue(q);}
 @Get(':id') @RequirePermission('pricing.approve') @Header('Cache-Control','no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity.userId,id);}
 @Get(':id/documents/:documentId/download') @RequirePermission('pricing.approve') @Header('Cache-Control','no-store') download(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Param('documentId',ParseUUIDPipe) docId:string){return this.svc.download(r.identity.userId,id,docId);}
 @Patch(':id/documents/:documentId/review') @RequirePermission('pricing.approve') @Header('Cache-Control','no-store') review(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Param('documentId',ParseUUIDPipe) docId:string,@Body() dto:BusinessDocumentReviewDto){return this.svc.reviewDocument(r.identity.userId,id,docId,dto);}
}
