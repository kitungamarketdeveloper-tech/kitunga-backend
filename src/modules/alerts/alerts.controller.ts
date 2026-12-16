import { Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { AlertsService, sources } from './alerts.service';

class AlertsQuery {
  @IsOptional() @IsIn(sources) source?: string;
  @IsOptional() @IsIn(['OPEN','ACKNOWLEDGED','CLOSED','ACTIVE']) status?: string;
  @IsOptional() @Type(() => Number) @IsIn([1,2]) priority?: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}

@Controller('admin/alerts')
@UseGuards(AuthGuard)
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(@Req() req: AuthRequest, @Query() query: AlertsQuery) {
    return this.alerts.list(req.identity, query);
  }

  @Get('summary')
  summary(@Req() req: AuthRequest) {
    return this.alerts.summary(req.identity);
  }

  @Post(':id/acknowledge')
  acknowledge(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.alerts.acknowledge(req.identity, id);
  }
}
