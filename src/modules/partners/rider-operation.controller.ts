import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Patch,Put,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { RiderOperationService } from './rider-operation.service';
import { RiderAvailabilityDto,RiderLocationDto,RiderZoneDto } from './rider-operation.dto';
@ApiTags('Rider — disponibilité') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('riders/me')
export class RiderOperationController{
 constructor(private readonly svc:RiderOperationService){}
 @Get('operation') @Header('Cache-Control','no-store') operation(@Req() r:AuthRequest){return this.svc.own(r.identity);}
 @Put('availability') @Header('Cache-Control','no-store') available(@Req() r:AuthRequest,@Body() dto:RiderAvailabilityDto){return this.svc.setAvailable(r.identity,dto);}
 @Put('location') @Header('Cache-Control','no-store') location(@Req() r:AuthRequest,@Body() dto:RiderLocationDto){return this.svc.location(r.identity,dto);}
}
@ApiTags('Administration — opérations Rider') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/riders')
export class AdminRiderOperationController{
 constructor(private readonly svc:RiderOperationService){}
 @Get(':id/operation') @RequirePermission('riders.read') @Header('Cache-Control','no-store') operation(@Param('id',ParseUUIDPipe) id:string){return this.svc.admin(id);}
 @Patch(':id/zone') @RequirePermission('riders.manage') @Header('Cache-Control','no-store') zone(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:RiderZoneDto){return this.svc.setZone(r.identity.userId,id,dto);}
 @Get(':id/location') @RequirePermission('riders.location.read') @Header('Cache-Control','no-store') location(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.lastLocation(r.identity.userId,id);}
}
