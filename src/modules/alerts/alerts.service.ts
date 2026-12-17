import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';

const permissions = {
  INCIDENT: 'missions.read',
  DISPUTE: 'disputes.read',
  RECONCILIATION: 'reconciliation.read',
  GPS_SIGNAL: 'missions.read',
  GPS_STATIONARY: 'missions.read',
  PICKUP_DELAY: 'missions.read',
  DELIVERY_DELAY: 'missions.read',
} as const;
export const sources = Object.keys(permissions) as Array<keyof typeof permissions>;
type Identity = AuthRequest['identity'];
type Query = { source?: string; status?: string; priority?: number; page: number; limit: number };

@Injectable()
export class AlertsService {
  constructor(private readonly db: PrismaService) {}

  private async scope(tx: Prisma.TransactionClient, i: Identity, write = false): Promise<string[]> {
    const s = await tx.session.findUnique({
      where: { id: i.sessionId }, include: { user: { include: { permissions: true } } },
    });
    if (!s || s.userId !== i.userId || s.revokedAt || s.expiresAt <= new Date()
      || !s.user.active || s.user.role !== i.role) throw new UnauthorizedException();
    if (i.role !== 'ADMIN' || !s.mfaVerifiedAt || !can(s.user, 'alerts.read')
      || (write && !can(s.user, 'alerts.acknowledge'))) throw new ForbiddenException();
    const allowed = sources.filter(source => can(s.user, permissions[source]) &&
      (!source.startsWith('GPS_') || can(s.user, 'riders.location.read')));
    if (!allowed.length) throw new ForbiddenException();
    return allowed;
  }

  list(i: Identity, q: Query) {
    return this.db.$transaction(async tx => {
      const allowed = await this.scope(tx, i);
      if (q.source && !allowed.includes(q.source)) throw new ForbiddenException();
      const where: Prisma.AdminAlertWhereInput = {
        source: q.source || { in: allowed },
        status: !q.status || q.status === 'ACTIVE' ? { in: ['OPEN','ACKNOWLEDGED'] } : q.status,
        priority: q.priority,
      };
      const total = await tx.adminAlert.count({ where });
      const items = await tx.adminAlert.findMany({
        where, orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        skip: (q.page - 1) * q.limit, take: q.limit,
      });
      return { items, total, page: q.page, limit: q.limit };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  summary(i: Identity) {
    return this.db.$transaction(async tx => {
      const allowed = await this.scope(tx, i);
      const groups = await tx.adminAlert.groupBy({
        by: ['source', 'priority', 'status'],
        where: { source: { in: allowed }, status: { in: ['OPEN','ACKNOWLEDGED'] } },
        _count: { _all: true },
      });
      return groups.map(({ source, priority, status, _count }) => ({
        source, priority, status, count: _count._all,
      }));
    });
  }

  acknowledge(i: Identity, id: string) {
    return this.db.$transaction(async tx => {
      const allowed = await this.scope(tx, i, true);
      const where = { id, source: { in: allowed } };
      const changed = await tx.adminAlert.updateMany({
        where: { ...where, status: 'OPEN' },
        data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedBy: i.userId },
      });
      const alert = await tx.adminAlert.findFirst({ where });
      if (!alert) throw new NotFoundException();
      if (alert.status !== 'ACKNOWLEDGED' || alert.acknowledgedBy !== i.userId)
        throw new ConflictException('Alerte clôturée ou déjà prise en charge par un autre agent.');
      if (changed.count === 1) await tx.accessAudit.create({ data: {
        actorId: i.userId, targetId: id, action: 'ALERT_ACKNOWLEDGED',
        details: { before: 'OPEN', after: 'ACKNOWLEDGED' },
      } });
      return alert;
    });
  }
}
