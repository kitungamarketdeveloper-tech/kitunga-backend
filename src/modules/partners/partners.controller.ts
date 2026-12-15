import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { FarmerProfileDto, RiderProfileDto, KycSubmitDto, KycReviewDto, KycDocumentReviewDto, PartnerQueryDto, KycQueryDto } from './partners.dto';
import { PartnersService } from './partners.service';
@ApiTags('Producteurs') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me')
export class FarmersController {
 constructor(private readonly svc:PartnersService){}
 @Get() @Header('Cache-Control','no-store') get(@Req() r:AuthRequest){return this.svc.get(r.identity.userId,'FARMER');}
 @Put() @Header('Cache-Control','no-store') save(@Req() r:AuthRequest,@Body() dto:FarmerProfileDto){return this.svc.save(r.identity.userId,'FARMER',dto);}
 @Get('kyc') @Header('Cache-Control','no-store') history(@Req() r:AuthRequest){return this.svc.history(r.identity.userId,'FARMER');}
 @Get('kyc/requirements') @Header('Cache-Control','no-store') requirements(@Req() r:AuthRequest){return this.svc.kycRequirements(r.identity.userId,'FARMER');}
 @Get('kyc/:id') @Header('Cache-Control','no-store') dossier(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.ownKyc(r.identity.userId,'FARMER',id);}
 @Post('kyc') @Header('Cache-Control','no-store') submit(@Req() r:AuthRequest,@Body() dto:KycSubmitDto){return this.svc.submit(r.identity.userId,'FARMER',dto);}
}
@ApiTags('Livreurs') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('riders/me')
export class RidersController {
 constructor(private readonly svc:PartnersService){}
 @Get() @Header('Cache-Control','no-store') get(@Req() r:AuthRequest){return this.svc.get(r.identity.userId,'RIDER');}
 @Put() @Header('Cache-Control','no-store') save(@Req() r:AuthRequest,@Body() dto:RiderProfileDto){return this.svc.save(r.identity.userId,'RIDER',dto);}
 @Get('kyc') @Header('Cache-Control','no-store') history(@Req() r:AuthRequest){return this.svc.history(r.identity.userId,'RIDER');}
 @Get('kyc/requirements') @Header('Cache-Control','no-store') requirements(@Req() r:AuthRequest){return this.svc.kycRequirements(r.identity.userId,'RIDER');}
 @Get('kyc/:id') @Header('Cache-Control','no-store') dossier(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.ownKyc(r.identity.userId,'RIDER',id);}
 @Post('kyc') @Header('Cache-Control','no-store') submit(@Req() r:AuthRequest,@Body() dto:KycSubmitDto){return this.svc.submit(r.identity.userId,'RIDER',dto);}
}
@ApiTags('Administration producteurs') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('farmers.read') @Controller('admin/farmers')
export class AdminFarmersController {
 constructor(private readonly svc:PartnersService){}
 @Get() @Header('Cache-Control','no-store') list(@Query() q:PartnerQueryDto){return this.svc.list('FARMER',q);}
 @Get(':id') @Header('Cache-Control','no-store') get(@Param('id',ParseUUIDPipe) id:string){return this.svc.adminGet(id,'FARMER');}
}
@ApiTags('Administration livreurs') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('riders.read') @Controller('admin/riders')
export class AdminRidersController {
 constructor(private readonly svc:PartnersService){}
 @Get() @Header('Cache-Control','no-store') list(@Query() q:PartnerQueryDto){return this.svc.list('RIDER',q);}
 @Get(':id') @Header('Cache-Control','no-store') get(@Param('id',ParseUUIDPipe) id:string){return this.svc.adminGet(id,'RIDER');}
}
@ApiTags('Administration KYC') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/kyc')
export class AdminKycController {
 constructor(private readonly svc:PartnersService){}
 @Get() @Header('Cache-Control','no-store') @RequirePermission('kyc.read') list(@Query() q:KycQueryDto){return this.svc.kycList(q);}
 @Get(':id') @Header('Cache-Control','no-store') @RequirePermission('kyc.read') get(@Param('id',ParseUUIDPipe) id:string){return this.svc.kycGet(id);}
 @Patch(':id/documents/:documentId/review') @Header('Cache-Control','no-store') @RequirePermission('kyc.review') document(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Param('documentId',ParseUUIDPipe) documentId:string,@Body() dto:KycDocumentReviewDto){return this.svc.reviewDocument(r.identity.userId,id,documentId,dto);}
 @Patch(':id/review') @Header('Cache-Control','no-store') @RequirePermission('kyc.review') review(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:KycReviewDto){return this.svc.review(r.identity.userId,id,dto);}
}
