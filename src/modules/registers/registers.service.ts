import { ForbiddenException, Injectable, PayloadTooLargeException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can, type Principal } from '../roles/permissions';
import { csv, period, rights, sources, type Entry, type Filters, type Preferences, type Source } from './registers.policy';

type Tx = Prisma.TransactionClient;
type Identity = AuthRequest['identity'];
type Group = Pick<Entry, 'source' | 'status' | 'currency'> & { count: number; total: string | null };
const defaults: Preferences = { days: 30, pageSize: 20, currency: 'ALL' };
const projection = { days: true, pageSize: true, currency: true } as const;

const payout = (kind: 'WITHDRAWAL' | 'REFUND') => Prisma.sql`
  SELECT d.id, d.kind AS source, COALESCE(d."providerReference", d.id) AS reference,
    d."createdAt" AS "occurredAt", d.state AS status, d.currency, d.gross AS amount
  FROM disbursements d WHERE d.kind = ${kind}`;
const queries: Record<Source, Prisma.Sql> = {
  ORDER: Prisma.sql`
    SELECT o.id, 'ORDER'::text AS source, o.reference, o."createdAt" AS "occurredAt",
      COALESCE(p.status,c.status) AS status, c.currency, o.subtotal AS amount
    FROM farmer_orders o JOIN checkouts c ON c.id=o."checkoutId"
    LEFT JOIN order_preparations p ON p."orderId"=o.id`,
  MISSION: Prisma.sql`
    SELECT id, 'MISSION'::text AS source, reference, "assignedAt" AS "occurredAt",
      status, NULL::text AS currency, NULL::bigint AS amount FROM rider_missions`,
  PAYMENT: Prisma.sql`
    SELECT p.id, 'PAYMENT'::text AS source, COALESCE(p."providerReference",c.reference) AS reference,
      p."createdAt" AS "occurredAt", p.state AS status, p.currency, p.amount
    FROM payment_intents p JOIN checkouts c ON c.id=p."checkoutId"`,
  WITHDRAWAL: payout('WITHDRAWAL'),
  REFUND: payout('REFUND'),
  RIDER_SETTLEMENT: Prisma.sql`
    SELECT id, 'RIDER_SETTLEMENT'::text AS source, reference, "paidAt" AS "occurredAt",
      'PAID'::text AS status, currency, amount FROM rider_settlements`,
};

function records(allowed: Source[], q: Filters, range?: ReturnType<typeof period>) {
  const selected = allowed.filter(source => !q.source || source === q.source);
  if (!selected.length) throw new ForbiddenException();
  const conditions = [Prisma.sql`TRUE`];
  if (range) conditions.push(Prisma.sql`"occurredAt" >= ${range.start} AND "occurredAt" < ${range.endExclusive}`);
  if (q.currency && q.currency !== 'ALL') conditions.push(Prisma.sql`currency = ${q.currency}`);
  if (q.status) conditions.push(Prisma.sql`status = ${q.status}`);
  if (q.reference) conditions.push(Prisma.sql`(id = ${q.reference} OR strpos(lower(reference),lower(${q.reference})) > 0)`);
  return Prisma.sql`FROM (${Prisma.join(selected.map(source => queries[source]), ' UNION ALL ')}) AS entries
    WHERE ${Prisma.join(conditions,' AND ')}`;
}

function rows(tx: Tx, sql: Prisma.Sql, limit: number, offset = 0) {
  return tx.$queryRaw<Entry[]>`SELECT id, source, reference, "occurredAt", status, currency, amount::text AS amount
    ${sql} ORDER BY "occurredAt" DESC, source, id DESC LIMIT ${limit} OFFSET ${offset}`;
}

@Injectable()
export class RegistersService {
  constructor(private readonly db: PrismaService) {}

  private run<T>(i: Identity, fn: (tx: Tx, user: Principal, allowed: Source[]) => Promise<T>) {
    return this.db.$transaction(async tx => {
      const s = await tx.session.findUnique({
        where: { id: i.sessionId }, include: { user: { include: { permissions: true } } },
      });
      if (!s || s.userId !== i.userId || s.revokedAt || s.expiresAt <= new Date()
        || !s.user.active || s.user.role !== i.role) throw new UnauthorizedException();
      if (i.role !== 'ADMIN' || !s.mfaVerifiedAt) throw new ForbiddenException();
      const allowed = sources.filter(source => can(s.user, rights[source]));
      return fn(tx, s.user, allowed);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  private async preferences(tx: Tx, userId: string) {
    return await tx.registerPreference.findUnique({ where: { userId }, select: projection }) ?? defaults;
  }

  private async filter(tx: Tx, userId: string, allowed: Source[], q: Filters) {
    const pref = await this.preferences(tx, userId);
    const range = period(q, pref.days);
    const currency = q.currency ?? (q.source === 'MISSION' ? 'ALL' : pref.currency);
    return { sql: records(allowed, { ...q, currency }, range), range, currency, limit: q.limit ?? pref.pageSize };
  }

  list(i: Identity, q: Filters) {
    return this.run(i, async (tx, user, allowed) => {
      const { sql, range, currency, limit } = await this.filter(tx, i.userId, allowed, q);
      const page = q.page ?? 1;
      const [count] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total ${sql}`;
      const items = await rows(tx, sql, limit, (page - 1) * limit);
      return { items, total: count.total, page, limit, range, currency };
    });
  }

  report(i: Identity, q: Filters) {
    return this.run(i, async (tx, user, allowed) => {
      const { sql, range, currency } = await this.filter(tx, i.userId, allowed, q);
      const groups = await tx.$queryRaw<Group[]>`
        SELECT source, status, currency, count(*)::int AS count, SUM(amount)::text AS total
        ${sql} GROUP BY source, status, currency ORDER BY source, status, currency`;
      return { groups, range, currency };
    });
  }

  exportCsv(i: Identity, q: Filters) {
    return this.run(i, async (tx, user, allowed) => {
      if (!can(user, 'registers.export')) throw new ForbiddenException();
      const { sql } = await this.filter(tx, i.userId, allowed, q);
      const items = await rows(tx, sql, 5001);
      if (items.length > 5000) throw new PayloadTooLargeException('Réduisez la période ou filtrez le registre.');
      await tx.accessAudit.create({ data: { actorId: i.userId, targetId: i.userId,
        action: 'REGISTER_EXPORTED', details: { count: items.length, sources: q.source ? [q.source] : allowed } } });
      return csv(items);
    });
  }

  search(i: Identity, term: string) {
    return this.run(i, async (tx, user, allowed) => {
      const usersAllowed = can(user, 'users.read');
      if (!usersAllowed && !allowed.length) throw new ForbiddenException();
      const entries = allowed.length ? await rows(tx, records(allowed, { reference: term }), 20) : [];
      const users = usersAllowed ? await tx.$queryRaw<{ id: string; role: string; name: string | null }[]>`
        SELECT u.id, u.role, c."displayName" AS name FROM users u
        LEFT JOIN customer_profiles c ON c."userId"=u.id AND ${can(user, 'customers.read')}
        WHERE u.id=${term} OR u.phone=${term} OR strpos(lower(c."displayName"),lower(${term})) > 0
        ORDER BY u.id LIMIT 20` : [];
      return { entries, users };
    });
  }

  settings(i: Identity) {
    return this.run(i, async (tx, user, allowed) => {
      if (!allowed.length) throw new ForbiddenException();
      return {
        preferences: await this.preferences(tx, i.userId), sources: allowed,
        timezone: 'Africa/Kinshasa', exportAllowed: can(user, 'registers.export'),
        operators: can(user, 'payment.operators.manage') ? await tx.mobileMoneyOperator.findMany({
          orderBy: [{ position: 'asc' }, { code: 'asc' }],
          select: { code: true, name: true, active: true, position: true, logoId: true },
        }) : null,
      };
    });
  }

  save(i: Identity, pref: Preferences) {
    return this.run(i, async (tx, user, allowed) => {
      if (!allowed.length) throw new ForbiddenException();
      const data = { currency: pref.currency, days: pref.days, pageSize: pref.pageSize };
      const before = await this.preferences(tx, i.userId);
      if (before.days === data.days && before.pageSize === data.pageSize && before.currency === data.currency)
        return before;
      await tx.accessAudit.create({ data: { actorId: i.userId, targetId: i.userId,
        action: 'REGISTER_PREFERENCES_UPDATED', details: { before: { ...before }, after: data } } });
      return tx.registerPreference.upsert({
        where: { userId: i.userId }, create: { userId: i.userId, ...data }, update: data, select: projection,
      });
    });
  }
}
