import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { DashboardService } from './dashboard.service';

class DashboardQuery {
  @Type(() => Number) @IsInt() @Min(1) @Max(90) days = 7;
}

@Controller('dashboard')
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  get(@Req() req: AuthRequest, @Query() q: DashboardQuery) {
    return this.dashboard.get(req.identity, q.days);
  }
}
