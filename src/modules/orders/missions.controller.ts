import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { MissionsService } from './missions.service';
import { AssignMissionDto,CandidateQuery,MissionQuery,RiderMissionDecisionDto,RevokeMissionDto,JourneyDto,HandoverDto } from './missions.dto';
@ApiTags('Missions Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/missions')
export class AdminMissionsController{
 constructor(private readonly svc:MissionsService){}
 @Get('ready-orders') @RequirePermission('missions.read') @Header('Cache-Control','private, no-store') ready(@Req() r:AuthRequest,@Query() q:MissionQuery){return this.svc.ready(r.identity,q);}
 @Get('orders/:id/candidates') @RequirePermission('missions.assign') @Header('Cache-Control','private, no-store') candidates(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:CandidateQuery){return this.svc.candidates(r.identity,id,q.radiusMeters);}
 @Post('orders/:id/assign') @RequirePermission('missions.assign') assign(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:AssignMissionDto){return this.svc.assign(r.identity,id,d);}
 @Get() @RequirePermission('missions.read') @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:MissionQuery){return this.svc.list(r.identity,q,true);}
 @Get(':id') @RequirePermission('missions.read') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id,true);}
 @Post(':id/revoke') @RequirePermission('missions.assign') revoke(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:RevokeMissionDto){return this.svc.decision(r.identity,id,{...d,action:'REVOKE'},true);}
}
@ApiTags('Missions Rider') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('riders/me/missions')
export class RiderMissionsController{
 constructor(private readonly svc:MissionsService){}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:MissionQuery){return this.svc.list(r.identity,q);}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id);}
 @Post(':id/journey') @Header('Cache-Control','private, no-store') journey(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:JourneyDto){return this.svc.journey(r.identity,id,d);}
 @Post(':id/decision') @Header('Cache-Control','private, no-store') decision(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:RiderMissionDecisionDto){return this.svc.decision(r.identity,id,d);}
}

@ApiTags('Collecte Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/orders')
export class FarmerHandoverController{
 constructor(private readonly svc:MissionsService){}
 @Post(':id/handover') @Header('Cache-Control','private, no-store') handover(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:HandoverDto){return this.svc.farmerJourney(r.identity,id,d);}
}
