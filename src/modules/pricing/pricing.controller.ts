import { Body,Controller,Delete,Get,Header,Param,ParseUUIDPipe,Patch,Post,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { ApprovalDto,PriceDto,PriceQuery,QuoteDto,PriceBatchDto,QuoteBatchDto,OfferQuery } from './pricing.dto';
import { PricingService } from './pricing.service';
@ApiTags('Tarification') @Controller('catalog/products/:id/prices')
export class PublicPricingController {constructor(private readonly svc:PricingService){} @Get() @Header('Cache-Control','no-store') offers(@Param('id',ParseUUIDPipe) id:string,@Query() q:OfferQuery){return this.svc.offers(id,q.segment,q.currency);}}
@ApiTags('Tarification acheteur') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('pricing')
export class CustomerPricingController {constructor(private readonly svc:PricingService){} @Post('quote') quote(@Req() r:AuthRequest,@Body() dto:QuoteDto){return this.svc.quote(r.identity.userId,dto);} @Post('quote/batch') @Header('Cache-Control','no-store') batch(@Req() r:AuthRequest,@Body() dto:QuoteBatchDto){return this.svc.quoteMany(r.identity.userId,dto.lines);}}
@ApiTags('Tarification producteur') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/products/:id/prices')
export class FarmerPricingController {constructor(private readonly svc:PricingService){} @Get() history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:PriceQuery){return this.svc.history(id,q,r.identity.userId);} @Put() save(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:PriceDto){return this.svc.save(id,r.identity.userId,dto);} @Put('batch') saveMany(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:PriceBatchDto){return this.svc.saveMany(id,r.identity.userId,dto.prices);} @Delete(':priceId') retire(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Param('priceId',ParseUUIDPipe) priceId:string){return this.svc.retire(id,priceId,r.identity.userId);}}
@ApiTags('Administration tarification') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/pricing')
export class AdminPricingController {constructor(private readonly svc:PricingService){} @Get('products/:id') @RequirePermission('pricing.read') history(@Param('id',ParseUUIDPipe) id:string,@Query() q:PriceQuery){return this.svc.history(id,q);} @Patch('customers/:id/approval') @RequirePermission('pricing.approve') approve(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ApprovalDto){return this.svc.approve(r.identity.userId,id,dto);}}
