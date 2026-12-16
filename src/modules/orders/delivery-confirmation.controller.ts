import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { DeliveryConfirmationService } from './delivery-confirmation.service';
import { OtpRequestDto,OtpVerifyDto,IncidentDto,ResolveIncidentDto,IncidentQuery } from './delivery-confirmation.dto';
@ApiTags('Confirmation Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/farmer-orders/:id')
export class CustomerConfirmationController{
 constructor(private readonly svc:DeliveryConfirmationService){}
 @Get('delivery-otp') @Header('Cache-Control','private, no-store') status(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.status(r.identity,id,'CUSTOMER');}
 @Post('delivery-otp') @Header('Cache-Control','private, no-store') request(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:OtpRequestDto){return this.svc.request(r.identity,id,d,'CUSTOMER');}
 @Post('incidents') report(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:IncidentDto){return this.svc.report(r.identity,id,d,'CUSTOMER');}
}
@ApiTags('Confirmation Rider') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('riders/me/missions/:id')
export class RiderConfirmationController{
 constructor(private readonly svc:DeliveryConfirmationService){}
 @Get('delivery-otp') @Header('Cache-Control','private, no-store') status(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.status(r.identity,id,'RIDER');}
 @Post('delivery-otp') @Header('Cache-Control','private, no-store') request(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:OtpRequestDto){return this.svc.request(r.identity,id,d,'RIDER');}
 @Post('delivery-otp/verify') @Header('Cache-Control','private, no-store') verify(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:OtpVerifyDto){return this.svc.verify(r.identity,id,d);}
 @Post('incidents') report(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:IncidentDto){return this.svc.report(r.identity,id,d,'RIDER');}
}
@ApiTags('Incidents Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/orders/:id/incidents')
export class FarmerIncidentController{
 constructor(private readonly svc:DeliveryConfirmationService){}
 @Post() report(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:IncidentDto){return this.svc.report(r.identity,id,d,'FARMER');}
}
@ApiTags('Incidents Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/mission-incidents')
export class AdminIncidentController{
 constructor(private readonly svc:DeliveryConfirmationService){}
 @Get() @RequirePermission('missions.read') @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:IncidentQuery){return this.svc.list(r.identity,q);}
 @Post(':id/resolve') @RequirePermission('missions.incidents.manage') resolve(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:ResolveIncidentDto){return this.svc.resolve(r.identity,id,d.resolution);}
}
