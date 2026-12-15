import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { CustomerAddressDto, CustomerProfileDto, CustomerQueryDto } from './customers.dto';
import { CustomersService } from './customers.service';
@ApiTags('Acheteurs') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me')
export class CustomersController {
 constructor(private readonly customers:CustomersService){}
 @Get() @Header('Cache-Control','no-store') get(@Req() r:AuthRequest){return this.customers.get(r.identity.userId);}
 @Put() @Header('Cache-Control','no-store') save(@Req() r:AuthRequest,@Body() dto:CustomerProfileDto){return this.customers.save(r.identity.userId,dto);}
 @Get('addresses') @Header('Cache-Control','no-store') list(@Req() r:AuthRequest){return this.customers.addresses(r.identity.userId);}
 @Get('addresses/:id') @Header('Cache-Control','no-store') getAddress(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.customers.getAddress(r.identity.userId,id);}
 @Post('addresses') @Header('Cache-Control','no-store') add(@Req() r:AuthRequest,@Body() dto:CustomerAddressDto){return this.customers.add(r.identity.userId,dto);}
 @Put('addresses/:id') @Header('Cache-Control','no-store') update(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:CustomerAddressDto){return this.customers.update(r.identity.userId,id,dto);}
 @Put('addresses/:id/default') @Header('Cache-Control','no-store') setDefault(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.customers.setDefault(r.identity.userId,id);}
 @Delete('addresses/:id') @HttpCode(204) async remove(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){await this.customers.remove(r.identity.userId,id);}
}
@ApiTags('Administration des acheteurs') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('customers.read') @Controller('admin/customers')
export class AdminCustomersController {
 constructor(private readonly customers:CustomersService){}
 @Get() @Header('Cache-Control','no-store') list(@Query() q:CustomerQueryDto){return this.customers.list(q);}
 @Get(':id') @Header('Cache-Control','no-store') get(@Param('id',ParseUUIDPipe) id:string){return this.customers.adminGet(id);}
}
