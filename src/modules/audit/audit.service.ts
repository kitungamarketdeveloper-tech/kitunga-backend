import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma, type AccessAudit } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { period } from '../registers/registers.policy';
import { publicDetails } from './audit.policy';

type Identity = AuthRequest['identity'];
type Tx = Prisma.TransactionClient;
type Filters = {
  from?: string; to?: string; term?: string; actorId?: string; targetId?: string;
  action?: string; category?: string; page: number; limit: number;
};
type EventRow = AccessAudit & { category: string; currentAdminName: string | null };
type Stats = { total: number; administrators: number; categories: number };

function query(names: boolean, where: Prisma.Sql) {
  return Prisma.sql`FROM access_audit a
    LEFT JOIN admin_identities u ON ${names} AND u."userId"=a."actorId"
    WHERE ${where}`;
}

function fetchEvents(tx: Tx, sql: Prisma.Sql, limit: number, offset = 0) {
  return tx.$queryRaw<EventRow[]>`
    SELECT a.id, a."actorId", a."actorRole", a."targetId", a.action, a."createdAt", a.details,
      kitunga_audit_category(a.action,a.details) AS category,
      NULLIF(trim(concat_ws(' ',u."firstName",u."lastName")), '') AS "currentAdminName"
    ${sql} ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${limit} OFFSET ${offset}`;
}

function present(row: EventRow) {
  return { ...row, details: publicDetails(row.action, row.details) };
}

@Injectable()
export class AuditService {
  constructor(private readonly db: PrismaService) {}

  private read<T>(i: Identity, fn: (tx: Tx, names: boolean) => Promise<T>) {
    return this.db.$transaction(async tx => {
      const s = await tx.session.findUnique({
        where: { id: i.sessionId }, include: { user: { include: { permissions: true } } },
      });
      if (!s || s.userId !== i.userId || s.revokedAt || s.expiresAt <= new Date()
        || !s.user.active || s.user.role !== i.role) throw new UnauthorizedException();
      if (!s.mfaVerifiedAt || !can(s.user,'audit.read')) throw new ForbiddenException();
      return fn(tx, can(s.user,'users.read'));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  list(i: Identity, q: Filters) {
    return this.read(i, async (tx, names) => {
      const range = period(q, 30);
      const parts = [Prisma.sql`a."createdAt" >= ${range.start} AND a."createdAt" < ${range.endExclusive}`];
      if (q.actorId) parts.push(Prisma.sql`a."actorId"=${q.actorId}`);
      if (q.targetId) parts.push(Prisma.sql`a."targetId"=${q.targetId}`);
      if (q.action) parts.push(Prisma.sql`a.action=${q.action}`);
      if (q.category) parts.push(Prisma.sql`kitunga_audit_category(a.action,a.details)=${q.category}`);
      if (q.term) parts.push(Prisma.sql`strpos(lower(concat_ws(' ',a."actorId",a.action,a."targetId",
        u."firstName",u."lastName")),lower(${q.term})) > 0`);
      const sql = query(names, Prisma.join(parts, ' AND '));
      const [summary] = await tx.$queryRaw<Stats[]>`
        SELECT count(*)::int AS total,
          (count(DISTINCT a."actorId") FILTER (WHERE a."actorRole"='ADMIN'))::int AS administrators,
          count(DISTINCT kitunga_audit_category(a.action,a.details))::int AS categories
        ${sql}`;
      const rows = await fetchEvents(tx, sql, q.limit, (q.page - 1) * q.limit);
      return { summary, items: rows.map(present), page: q.page, limit: q.limit, range };
    });
  }

  detail(i: Identity, id: string) {
    return this.read(i, async (tx, names) => {
      const [event] = await fetchEvents(tx, query(names, Prisma.sql`a.id=${id}`), 1);
      if (!event) throw new NotFoundException();
      return present(event);
    });
  }
}
