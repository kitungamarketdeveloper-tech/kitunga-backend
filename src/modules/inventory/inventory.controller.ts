import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { AdjustStockDto, InventoryQuery, ThresholdDto } from './inventory.dto';
import { InventoryService } from './inventory.service';
@ApiTags('Stocks producteurs') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/products/:id/inventory')
export class FarmerInventoryController {
 constructor(private readonly svc:InventoryService){}
 @Get() read(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest){return this.svc.read(id,r.identity.userId);}
 @Get('movements') history(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Query() q:InventoryQuery){return this.svc.history(id,q,r.identity.userId);}
 @Post('adjustments') adjust(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Body() d:AdjustStockDto){return this.svc.adjust(id,r.identity.userId,d.delta,d.reason);}
 @Put('threshold') threshold(@Param('id',ParseUUIDPipe) id:string,@Req() r:AuthRequest,@Body() d:ThresholdDto){return this.svc.threshold(id,r.identity.userId,d.lowThreshold);}
}
@ApiTags('Administration stocks') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/inventory')
export class AdminInventoryController {
 constructor(private readonly svc:InventoryService){}
 @Get() @RequirePermission('inventory.read') list(@Query() q:InventoryQuery){return this.svc.list(q);}
 @Get(':id') @RequirePermission('inventory.read') read(@Param('id',ParseUUIDPipe) id:string){return this.svc.read(id);}
 @Get(':id/movements') @RequirePermission('inventory.read') history(@Param('id',ParseUUIDPipe) id:string,@Query() q:InventoryQuery){return this.svc.history(id,q);}
}
