import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Post,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { PreparationService } from './preparation.service';
import { FarmerPreparationDto,ResumePreparationDto } from './preparation.dto';
@ApiTags('Préparation Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/orders/:id/preparation')
export class FarmerPreparationController{
 constructor(private readonly svc:PreparationService){}
 @Get() @Header('Cache-Control','private, no-store') history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.history(r.identity,id);}
 @Post() @Header('Cache-Control','private, no-store') change(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:FarmerPreparationDto){return this.svc.change(r.identity,id,d);}
}
@ApiTags('Préparation Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/farmer-orders/:id/preparation')
export class AdminPreparationController{
 constructor(private readonly svc:PreparationService){}
 @Get() @RequirePermission('orders.read') @Header('Cache-Control','private, no-store') history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.history(r.identity,id,true);}
 @Post('resume') @RequirePermission('orders.preparation.manage') @Header('Cache-Control','private, no-store') resume(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:ResumePreparationDto){return this.svc.change(r.identity,id,{...d,action:'RESUME'},true);}
}
