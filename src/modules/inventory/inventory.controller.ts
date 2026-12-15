import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { AdjustStockDto, InventoryQuery, ReservationQuery, ThresholdDto } from './inventory.dto';
import { InventoryService } from './inventory.service';
@ApiTags('Stocks producteurs') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/products/:id/inventory')
export class FarmerInventoryController {
 constructor(private readonly svc:InventoryService){}
 @Get() read(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest){return this.svc.read(id,r.identity.userId);}
 @Get('reservations') @Header('Cache-Control','no-store') reservations(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Query() q:ReservationQuery){return this.svc.reservations(id,q,r.identity.userId);}
 @Get('movements') history(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Query() q:InventoryQuery){return this.svc.history(id,q,r.identity.userId);}
 @Post('adjustments') adjust(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Body() d:AdjustStockDto){return this.svc.adjust(id,r.identity.userId,d.delta,d.reason,d.requestId);}
 @Put('threshold') threshold(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Body() d:ThresholdDto){return this.svc.threshold(id,r.identity.userId,d.lowThreshold);}
}
@ApiTags('Stocks producteurs') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/inventory')
export class FarmerInventoryListController{
 constructor(private readonly svc:InventoryService){}
 @Get() @Header('Cache-Control','no-store') list(@Req() r:AuthRequest,@Query() q:InventoryQuery){return this.svc.list(q,r.identity.userId);}
}
@ApiTags('Administration stocks') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/inventory')
export class AdminInventoryController {
 constructor(private readonly svc:InventoryService){}
 @Get() @RequirePermission('inventory.read') list(@Query() q:InventoryQuery){return this.svc.list(q);}
 @Get(':id') @RequirePermission('inventory.read') read(@Param('id',ParseUUIDPipe) id:string){return this.svc.read(id);}
 @Get(':id/reservations') @RequirePermission('inventory.read') @Header('Cache-Control','no-store') reservations(@Param('id',ParseUUIDPipe) id:string,@Query() q:ReservationQuery){return this.svc.reservations(id,q);}
 @Get(':id/movements') @RequirePermission('inventory.read') history(@Param('id',ParseUUIDPipe) id:string,@Query() q:InventoryQuery){return this.svc.history(id,q);}
}
