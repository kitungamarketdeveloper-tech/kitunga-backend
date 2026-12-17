import { Controller, Header, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { MissionRouteService } from './mission-route.service';

@ApiTags('Supervision Admin')
@ApiBearerAuth()
@UseGuards(AuthGuard, PermissionsGuard)
@RequirePermission('riders.location.read')
@Controller('admin/missions')
export class AdminMissionRouteController {
  constructor(private readonly service: MissionRouteService, private readonly rate: AuthRateLimit) {}

  @Post(':id/route')
  @Header('Cache-Control', 'private, no-store')
  async calculate(@Req() request: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.rate.check('mission-route-request', request.identity.userId, 12, 60);
    return this.service.compute(request.identity, id);
  }
}
