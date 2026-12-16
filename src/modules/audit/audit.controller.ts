import { Controller, Get, Header, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { categories } from './audit.policy';
import { AuditService } from './audit.service';

class AuditQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() @Length(2,100) term?: string;
  @IsOptional() @IsString() @Length(1,100) actorId?: string;
  @IsOptional() @IsString() @Length(1,150) targetId?: string;
  @IsOptional() @Matches(/^[A-Z0-9_]{2,100}$/) action?: string;
  @IsOptional() @IsIn(categories) category?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}

@Controller('admin/audit')
@UseGuards(AuthGuard)
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Req() req: AuthRequest, @Query() q: AuditQuery) {
    return this.service.list(req.identity, q);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  detail(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(req.identity, id);
  }
}
