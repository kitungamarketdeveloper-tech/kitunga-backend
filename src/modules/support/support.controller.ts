import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Type, Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { actions, categories, statuses } from './support.policy';
import { SupportService } from './support.service';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

class MessageDto {
  @Transform(trim) @IsString() @Length(1, 4000) body!: string;
}
class OpenDto extends MessageDto {
  @IsIn(categories) category!: string;
  @Transform(trim) @IsString() @Length(3, 150) subject!: string;
}
class EventDto extends MessageDto {
  @IsInt() @Min(1) @Max(2147483646) version!: number;
  @IsIn(actions) action!: string;
}
class PageDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
class ListDto extends PageDto {
  @IsOptional() @IsIn(statuses) status?: string;
}

@Controller('support/tickets')
@UseGuards(AuthGuard)
export class SupportController {
  constructor(private readonly service: SupportService) {}

  @Post()
  open(@Req() req: AuthRequest, @Body() dto: OpenDto) {
    return this.service.open(req.identity, dto);
  }

  @Get()
  list(@Req() req: AuthRequest, @Query() q: ListDto) {
    return this.service.list(req.identity, q);
  }

  @Get(':id')
  detail(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Query() q: PageDto) {
    return this.service.detail(req.identity, id, q);
  }

  @Post(':id/events')
  append(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EventDto) {
    return this.service.append(req.identity, id, dto);
  }
}
