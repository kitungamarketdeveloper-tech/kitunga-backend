import { Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { NotificationsService } from './notifications.service';

class InboxQuery {
  @IsOptional() @IsUUID() before?: string;
  @IsOptional() @IsIn(['all', 'unread']) filter?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly inbox: NotificationsService) {}

  @Get()
  list(@Req() req: AuthRequest, @Query() query: InboxQuery) {
    return this.inbox.list(req.identity.userId, query);
  }

  @Get('unread-count')
  count(@Req() req: AuthRequest) {
    return this.inbox.count(req.identity.userId);
  }

  @Post('read-all')
  readAll(@Req() req: AuthRequest) {
    return this.inbox.readAll(req.identity.userId);
  }

  @Post(':id/read')
  read(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.inbox.read(req.identity.userId, id);
  }
}
