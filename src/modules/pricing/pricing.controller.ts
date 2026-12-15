import { Body,Controller,Delete,Get,Param,ParseUUIDPipe,Patch,Post,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { ApprovalDto,PriceDto,PriceQuery,QuoteDto } from './pricing.dto';
import { PricingService } from './pricing.service';
@ApiTags('Tarification') @Controller('catalog/products/:id/prices')
export class PublicPricingController {constructor(private readonly svc:PricingService){} @Get() offers(@Param('id',ParseUUIDPipe) id:string){return this.svc.offers(id);}}
@ApiTags('Tarification acheteur') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('pricing')
export class CustomerPricingController {constructor(private readonly svc:PricingService){} @Post('quote') quote(@Req() r:AuthRequest,@Body() dto:QuoteDto){return this.svc.quote(r.identity.userId,dto);}}
@ApiTags('Tarification producteur') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/products/:id/prices')
export class FarmerPricingController {constructor(private readonly svc:PricingService){} @Get() history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:PriceQuery){return this.svc.history(id,q,r.identity.userId);} @Put() save(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:PriceDto){return this.svc.save(id,r.identity.userId,dto);} @Delete(':priceId') retire(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Param('priceId',ParseUUIDPipe) priceId:string){return this.svc.retire(id,priceId,r.identity.userId);}}
@ApiTags('Administration tarification') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/pricing')
export class AdminPricingController {constructor(private readonly svc:PricingService){} @Get('products/:id') @RequirePermission('pricing.read') history(@Param('id',ParseUUIDPipe) id:string,@Query() q:PriceQuery){return this.svc.history(id,q);} @Patch('customers/:id/approval') @RequirePermission('pricing.approve') approve(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ApprovalDto){return this.svc.approve(r.identity.userId,id,dto);}}
