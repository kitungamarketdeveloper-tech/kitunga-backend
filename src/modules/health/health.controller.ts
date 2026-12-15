import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { HealthService } from './health.service';
@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}
  @Get('live')
  @ApiOkResponse({ description: 'Processus actif' })
  live() { return { status: 'ok', service: 'kitunga-backend' }; }
  @Get('ready')
  @ApiOkResponse({ description: 'PostgreSQL/PostGIS et Redis disponibles' })
  @ApiServiceUnavailableResponse({ description: 'Dépendance indisponible' })
  async ready() { if (!(await this.health.isReady())) throw new ServiceUnavailableException(); return { status: 'ready' }; }
}
