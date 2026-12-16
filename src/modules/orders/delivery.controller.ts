import { Body,Controller,Delete,Get,Header,Param,ParseUUIDPipe,Post,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { DeliveryService } from './delivery.service';
import { ZoneDto,ZoneUpdateDto,TariffDto } from './delivery.dto';
import { InventoryQuery } from '../inventory/inventory.dto';
@ApiTags('Configuration livraison') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/delivery')
export class AdminDeliveryController{
 constructor(private readonly svc:DeliveryService){}
 @Get('zones') @RequirePermission('delivery.read') @Header('Cache-Control','private, no-store') zones(@Req() r:AuthRequest){return this.svc.zones(r.identity);}
 @Post('zones') @RequirePermission('delivery.manage') create(@Req() r:AuthRequest,@Body() d:ZoneDto){return this.svc.saveZone(r.identity,d);}
 @Put('zones/:id') @RequirePermission('delivery.manage') update(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:ZoneUpdateDto){return this.svc.saveZone(r.identity,d,id);}
 @Get('tariffs') @RequirePermission('delivery.read') @Header('Cache-Control','private, no-store') tariffs(@Req() r:AuthRequest,@Query() q:InventoryQuery){return this.svc.tariffs(r.identity,q.page,q.limit);}
 @Put('tariffs') @RequirePermission('delivery.manage') save(@Req() r:AuthRequest,@Body() d:TariffDto){return this.svc.saveTariff(r.identity,d);}
 @Delete('tariffs/:id') @RequirePermission('delivery.manage') retire(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.retire(r.identity,id);}
 @Get('quotes/:id') @RequirePermission('orders.read') @Header('Cache-Control','private, no-store') quote(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.getQuote(r.identity,id,'ADMIN');}
}
@ApiTags('Frais de livraison Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/orders/:id/delivery-quote')
export class CustomerDeliveryController{
 constructor(private readonly svc:DeliveryService){}
 @Post() @Header('Cache-Control','private, no-store') quote(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.quote(r.identity,id);}
 @Get() @Header('Cache-Control','private, no-store') get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.getQuote(r.identity,id,'CUSTOMER');}
}
