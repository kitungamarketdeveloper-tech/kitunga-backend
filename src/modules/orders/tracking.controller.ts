import { Controller,Get,Header,Param,ParseUUIDPipe,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt,IsISO8601,IsOptional,Matches,Max,Min,IsIn } from 'class-validator';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { TrackingService } from './tracking.service';
class TrackingQuery{
 @ApiPropertyOptional({enum:['true','false']}) @IsOptional() @IsIn(['true','false']) route='false';
}
class HistoryQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(500) limit=100;
 @ApiPropertyOptional() @IsOptional() @IsISO8601({strict:true}) @Matches(/(?:Z|[+-]\d{2}:\d{2})$/) before?:string;
}
@ApiTags('Tracking Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/farmer-orders')
export class CustomerTrackingController{
 constructor(private readonly svc:TrackingService,private readonly rate:AuthRateLimit){}
 @Get(':id/tracking') @Header('Cache-Control','private, no-store') async get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:TrackingQuery){await this.rate.check('tracking-read',r.identity.userId,60,60);return this.svc.snapshot(r.identity,id,'CUSTOMER',q.route==='true');}
}
@ApiTags('Tracking Rider') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('riders/me/missions')
export class RiderTrackingController{
 constructor(private readonly svc:TrackingService,private readonly rate:AuthRateLimit){}
 @Get(':id/tracking') @Header('Cache-Control','private, no-store') async get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:TrackingQuery){await this.rate.check('tracking-read',r.identity.userId,60,60);return this.svc.snapshot(r.identity,id,'RIDER',q.route==='true');}
}
@ApiTags('Tracking Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('riders.location.read') @Controller('admin/missions')
export class AdminTrackingController{
 constructor(private readonly svc:TrackingService,private readonly rate:AuthRateLimit){}
 @Get(':id/tracking') @Header('Cache-Control','private, no-store') async get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:TrackingQuery){await this.rate.check('tracking-read',r.identity.userId,60,60);return this.svc.snapshot(r.identity,id,'ADMIN',q.route==='true',true);}
 @Get(':id/tracking/history') @Header('Cache-Control','private, no-store') async history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:HistoryQuery){await this.rate.check('tracking-history',r.identity.userId,30,60);return this.svc.history(r.identity,id,q.limit,q.before);}
}

class FleetQuery{
 @IsOptional() @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i) after?:string;
}
@ApiTags('Supervision Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('riders.location.read') @Controller('admin/tracking')
export class AdminFleetController{
 constructor(private readonly svc:TrackingService,private readonly rate:AuthRateLimit){}
 @Get('fleet') @Header('Cache-Control','private, no-store') async fleet(@Req() r:AuthRequest,@Query() q:FleetQuery){await this.rate.check('tracking-fleet',r.identity.userId,60,60);return this.svc.fleet(r.identity,q.after);}
}
