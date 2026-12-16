import { Controller,Get,Header,Param,ParseUUIDPipe,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { EscrowService } from './escrow.service';
import { EscrowQuery } from './escrow.dto';
@ApiTags('Séquestre Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/farmer-orders')
export class CustomerEscrowController{
 constructor(private readonly svc:EscrowService){}
 @Get(':id/escrow') @Header('Cache-Control','private, no-store') order(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.order(r.identity,id,'CUSTOMER');}
}
@ApiTags('Séquestre Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/orders')
export class FarmerEscrowController{
 constructor(private readonly svc:EscrowService){}
 @Get(':id/escrow') @Header('Cache-Control','private, no-store') order(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.order(r.identity,id,'FARMER');}
}
@ApiTags('Séquestre Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/escrow')
export class AdminEscrowController{
 constructor(private readonly svc:EscrowService){}
 @Get() @RequirePermission('escrow.read') @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:EscrowQuery){return this.svc.list(r.identity,q);}
 @Get('orders/:id') @RequirePermission('escrow.read') @Header('Cache-Control','private, no-store') order(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.order(r.identity,id,'ADMIN');}
 @Post('checkouts/:id/recover') @RequirePermission('escrow.recover') recover(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.recover(r.identity,id);}
}
