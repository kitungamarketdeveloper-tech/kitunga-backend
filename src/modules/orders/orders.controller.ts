import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { FarmerOrderQueryDto } from './preparation.dto';
import { OrderGeographyService } from './order-geography.service';
import { OrdersService } from './orders.service';
import { CheckoutDto,OrderQueryDto } from './checkout.dto';
@ApiTags('Checkout Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/orders')
export class CustomerOrdersController{
 constructor(private readonly svc:OrdersService,private readonly geo:OrderGeographyService){}
 @Get(':id/logistics') @Header('Cache-Control','private, no-store') logistics(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.geo.get(r.identity,id,'CUSTOMER');}
 @Post('checkout') @Header('Cache-Control','private, no-store') create(@Req() r:AuthRequest,@Body() d:CheckoutDto){return this.svc.create(r.identity,d);}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:OrderQueryDto){return this.svc.list(r.identity,q,'CUSTOMER');}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id,'CUSTOMER');}
 @Post(':id/cancel') @Header('Cache-Control','private, no-store') cancel(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.cancel(r.identity,id);}
}
@ApiTags('Commandes Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/orders')
export class FarmerOrdersController{
 constructor(private readonly svc:OrdersService){}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:FarmerOrderQueryDto){return this.svc.farmerList(r.identity,q);}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.farmerDetail(r.identity,id);}
}
@ApiTags('Commandes Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('orders.read') @Controller('admin/orders')
export class AdminOrdersController{
 constructor(private readonly svc:OrdersService,private readonly geo:OrderGeographyService){}
 @Get(':id/logistics') @Header('Cache-Control','private, no-store') logistics(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.geo.get(r.identity,id,'ADMIN');}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:OrderQueryDto){return this.svc.list(r.identity,q,'ADMIN');}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id,'ADMIN');}
}
