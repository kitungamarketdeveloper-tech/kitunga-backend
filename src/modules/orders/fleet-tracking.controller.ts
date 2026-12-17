import { Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { FleetSummaryService } from './fleet-summary.service';
import { FleetTrackingService } from './fleet-tracking.service';

class FleetQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  after?: string;
}

@ApiTags('Supervision Admin')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@RequirePermission('riders.location.read')
@Controller('admin/tracking')
export class AdminFleetController {
  constructor(private readonly fleet: FleetTrackingService, private readonly rate: AuthRateLimit, private readonly summaries: FleetSummaryService) {}

  @Get('fleet/summary')
  @Header('Cache-Control', 'private, no-store')
  async summary(@Req() request: AuthRequest) {
    await this.rate.check('tracking-fleet-summary', request.identity.userId, 12, 60);
    return this.summaries.summary(request.identity);
  }

  @Get('fleet')
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() request: AuthRequest, @Query() query: FleetQuery) {
    await this.rate.check('tracking-fleet', request.identity.userId, 60, 60);
    return this.fleet.page(request.identity, query.after);
  }
}
