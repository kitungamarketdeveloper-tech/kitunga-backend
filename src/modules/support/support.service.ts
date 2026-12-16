import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { nextStatus } from './support.policy';

type Identity = AuthRequest['identity'];
type Page = { page: number; limit: number };
const pagination = (q: Page) => ({ skip: (q.page - 1) * q.limit, take: q.limit });
const visibleEvent = { version: true, staff: true, action: true, body: true, createdAt: true } as const;

@Injectable()
export class SupportService {
  constructor(private readonly db: PrismaService) {}

  private async scope(tx: Prisma.TransactionClient, i: Identity, write = false) {
    const s = await tx.session.findUnique({
      where: { id: i.sessionId }, include: { user: { include: { permissions: true } } },
    });
    if (!s || s.userId !== i.userId || s.revokedAt || s.expiresAt <= new Date()
      || !s.user.active || s.user.role !== i.role) throw new UnauthorizedException();
    if (i.role === 'ADMIN') {
      if (!s.mfaVerifiedAt || !can(s.user, 'support.read')
        || (write && !can(s.user, 'support.manage'))) throw new ForbiddenException();
      return {};
    }
    if (!['CUSTOMER', 'FARMER', 'RIDER'].includes(i.role)) throw new ForbiddenException();
    return { ownerId: i.userId };
  }

  open(i: Identity, dto: { category: string; subject: string; body: string }) {
    return this.db.$transaction(async tx => {
      if (i.role === 'ADMIN') throw new ForbiddenException();
      await this.scope(tx, i);
      return tx.supportTicket.create({
        data: {
          ownerId: i.userId, category: dto.category, subject: dto.subject,
          events: { create: { version: 1, actorId: i.userId, staff: false, action: 'OPEN', body: dto.body } },
        },
      });
    });
  }

  list(i: Identity, q: Page & { status?: string }) {
    return this.db.$transaction(async tx => {
      const where = { ...await this.scope(tx, i), status: q.status };
      return tx.supportTicket.findMany({
        where, ...pagination(q), orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });
    });
  }

  detail(i: Identity, id: string, q: Page) {
    return this.db.$transaction(async tx => {
      const ticket = await tx.supportTicket.findFirst({
        where: { id, ...await this.scope(tx, i) },
        include: { events: { ...pagination(q), orderBy: { version: 'asc' }, select: visibleEvent } },
      });
      if (!ticket) throw new NotFoundException();
      return ticket;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  append(i: Identity, id: string, dto: { action: string; body: string; version: number }) {
    return this.db.$transaction(async tx => {
      const where = { id, ...await this.scope(tx, i, true) };
      const ticket = await tx.supportTicket.findFirst({ where });
      if (!ticket) throw new NotFoundException();
      const staff = i.role === 'ADMIN';
      const status = nextStatus(ticket.status, dto.action, staff);
      if (!status || ticket.version !== dto.version) throw new ConflictException();
      const updated = await tx.supportTicket.updateMany({
        where: { ...where, version: dto.version },
        data: { status, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConflictException();
      const event = await tx.supportEvent.create({
        data: { ticketId: id, version: dto.version + 1, actorId: i.userId, staff, action: dto.action, body: dto.body },
        select: visibleEvent,
      });
      return { id, status, version: event.version, event };
    });
  }
}
