import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { ActivationDto, CatalogQuery, CategoryDto, CategoryUpdateDto, ModerationDto, ProductDto, UNITS } from './catalog.dto';
import { UNIT_DEFINITIONS } from './category.policy';
import { MarketQuery,MarketContextDto,FeaturedDto } from './market-query.dto';
import { MarketSearchService } from './market-search.service';
import { MediaBindingService } from '../media/media-binding.service';
import { CatalogService } from './catalog.service';
@ApiTags('Catalogue') @Controller('catalog')
export class CatalogController {
 constructor(private readonly svc:CatalogService,private readonly market:MarketSearchService,private readonly media:MediaBindingService){}
 @Get('home') @Header('Cache-Control','no-store') async home(@Query() q:MarketContextDto){const base=Object.assign(new MarketQuery(),q,{limit:12,availability:'IN_STOCK',sort:'newest'});const [categories,banners,recommended,newest]=await Promise.all([this.svc.categories(),this.media.banners(q.segment),this.market.list(base,true),this.market.list(base)]);return {segment:q.segment,currency:q.currency,categories,banners,recommended:{source:'EDITORIAL',items:recommended.items},newest:newest.items,popular:{source:'NOT_AVAILABLE',items:[]}};}
 @Get('categories') categories(){return this.svc.categories();}
 @Get('units') units(){return UNITS;}
 @Get('unit-definitions') unitDefinitions(){return UNIT_DEFINITIONS;}
 @Get('categories/:id') category(@Param('id',ParseUUIDPipe) id:string){return this.svc.category(id);}
 @Get('products') @Header('Cache-Control','no-store') list(@Query() q:MarketQuery){return this.market.list(q);}
 @Get('products/:id') get(@Param('id',ParseUUIDPipe) id:string){return this.svc.get(id,'public');}
 @Get('products/:id/images/:mediaId') @Header('Cache-Control','no-store') image(@Param('id',ParseUUIDPipe) id:string,@Param('mediaId',ParseUUIDPipe) mediaId:string){return this.svc.image(id,mediaId);}
}
@ApiTags('Catalogue producteur') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/products')
export class FarmerCatalogController {
 constructor(private readonly svc:CatalogService){}
 @Get() list(@Req() r:AuthRequest,@Query() q:CatalogQuery){return this.svc.list(q,'farmer',r.identity.userId);}
 @Get(':id') get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.get(id,'farmer',r.identity.userId);}
 @Post() create(@Req() r:AuthRequest,@Body() dto:ProductDto){return this.svc.save(r.identity.userId,dto);}
 @Put(':id') update(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ProductDto){return this.svc.save(r.identity.userId,dto,id);}
 @Patch(':id/active') active(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ActivationDto){return this.svc.activate(r.identity.userId,id,dto.active);}
}
@ApiTags('Administration catalogue') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/catalog')
export class AdminCatalogController {
 constructor(private readonly svc:CatalogService,private readonly market:MarketSearchService){}
 @Patch('products/:id/featured') @RequirePermission('catalog.manage') featured(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:FeaturedDto){return this.market.featured(r.identity.userId,id,dto.rank);}
 @Get('categories') @RequirePermission('catalog.read') categories(){return this.svc.categories(true);}
 @Get('categories/:id') @RequirePermission('catalog.read') category(@Param('id',ParseUUIDPipe) id:string){return this.svc.category(id,true);}
 @Put('categories/:id') @RequirePermission('catalog.manage') updateCategory(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:CategoryUpdateDto){return this.svc.updateCategory(r.identity.userId,id,dto);}
 @Post('categories') @RequirePermission('catalog.manage') create(@Req() r:AuthRequest,@Body() dto:CategoryDto){return this.svc.createCategory(r.identity.userId,dto);}
 @Patch('categories/:id/active') @RequirePermission('catalog.manage') active(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ActivationDto){return this.svc.categoryStatus(r.identity.userId,id,dto.active);}
 @Get('products') @RequirePermission('catalog.read') list(@Query() q:CatalogQuery){return this.svc.list(q,'admin');}
 @Get('products/:id') @RequirePermission('catalog.read') get(@Param('id',ParseUUIDPipe) id:string){return this.svc.get(id,'admin');}
 @Patch('products/:id/moderation') @RequirePermission('catalog.manage') moderate(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ModerationDto){return this.svc.moderate(r.identity.userId,id,dto.blocked,dto.reason);}
}
