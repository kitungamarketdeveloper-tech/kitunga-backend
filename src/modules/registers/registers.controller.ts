import { Body, Controller, Get, Header, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { sources, type Source } from './registers.policy';
import { RegistersService } from './registers.service';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class FilterDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsIn(['ALL','USD','CDF']) currency?: string;
  @IsOptional() @IsIn(sources) source?: Source;
  @IsOptional() @Matches(/^[A-Z_]{2,48}$/) status?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(3,100) reference?: string;
}
class PageDto extends FilterDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
class SearchDto {
  @Transform(trim) @IsString() @Length(3,100) term!: string;
}
class PreferencesDto {
  @IsInt() @Min(1) @Max(366) days!: number;
  @IsInt() @Min(1) @Max(100) pageSize!: number;
  @IsIn(['ALL','USD','CDF']) currency!: string;
}

@Controller('admin')
@UseGuards(AuthGuard)
export class RegistersController {
  constructor(private readonly service: RegistersService) {}

  @Get('registers')
  list(@Req() req: AuthRequest, @Query() q: PageDto) {
    return this.service.list(req.identity, q);
  }

  @Get('reports/activity')
  report(@Req() req: AuthRequest, @Query() q: FilterDto) {
    return this.service.report(req.identity, q);
  }

  @Get('registers/export')
  @Header('Cache-Control','no-store')
  @Header('Content-Type','text/csv; charset=utf-8')
  @Header('Content-Disposition','attachment; filename="kitunga-registre.csv"')
  exportCsv(@Req() req: AuthRequest, @Query() q: FilterDto) {
    return this.service.exportCsv(req.identity, q);
  }

  @Post('search')
  search(@Req() req: AuthRequest, @Body() body: SearchDto) {
    return this.service.search(req.identity, body.term);
  }

  @Get('settings/registers')
  settings(@Req() req: AuthRequest) {
    return this.service.settings(req.identity);
  }

  @Put('settings/registers')
  save(@Req() req: AuthRequest, @Body() body: PreferencesDto) {
    return this.service.save(req.identity, body);
  }
}
