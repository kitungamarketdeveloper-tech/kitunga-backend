import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can, type Principal } from '../roles/permissions';
import { naturalBalance } from '../ledger/ledger.policy';
import { WALLET_KINDS, walletAmounts } from '../wallet/wallet.policy';
import { currencies, reportingWindow } from './dashboard.policy';

type Tx = Prisma.TransactionClient;
type Period = ReturnType<typeof reportingWindow>;

@Injectable()
export class DashboardService {
  constructor(private readonly db: PrismaService) {}

  get(i: AuthRequest['identity'], days = 7) {
    return this.db.$transaction(async tx => {
      const s = await tx.session.findUnique({
        where: { id: i.sessionId }, include: { user: { include: { permissions: true } } },
      });
      if (!s || s.userId !== i.userId || s.revokedAt || s.expiresAt <= new Date()
        || !s.user.active || s.user.role !== i.role) throw new UnauthorizedException();
      const period = reportingWindow(new Date(), days);
      if (i.role === 'ADMIN' && s.mfaVerifiedAt)
        return { role: 'ADMIN' as const, period, ...await this.admin(tx, s.user, period) };
      if (i.role === 'FARMER')
        return { role: 'FARMER' as const, period, ...await this.farmer(tx, i.userId, period) };
      if (i.role === 'RIDER')
        return { role: 'RIDER' as const, period, ...await this.rider(tx, i.userId, period) };
      throw new ForbiddenException();
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  private async admin(tx: Tx, user: Principal, p: Period) {
    const orders = can(user, 'orders.read');
    const escrow = can(user, 'escrow.read');
    const missions = can(user, 'missions.read');
    const disputes = can(user, 'disputes.read');
    if (!orders && !escrow && !missions && !disputes) throw new ForbiddenException();
    const rows = orders ? await tx.$queryRaw<{ day: string; count: number }[]>`
      SELECT to_char("allocatedAt" + interval '1 hour', 'YYYY-MM-DD') AS day, count(*)::int AS count
      FROM order_escrows WHERE "allocatedAt" BETWEEN ${p.start} AND ${p.asOf}
      GROUP BY 1` : [];
    const activity = orders ? p.labels.map(day => ({
      day, orders: rows.find(row => row.day === day)?.count ?? 0,
    })) : null;
    const recent = orders ? await tx.orderEscrow.findMany({
      where: { allocatedAt: { gte: p.start, lte: p.asOf } },
      orderBy: [{ allocatedAt: 'desc' }, { orderId: 'desc' }], take: 10,
      select: {
        allocatedAt: true, currency: true, gross: true, deliveryFee: true,
        order: { select: {
          id: true, reference: true, preparation: { select: { status: true } },
          checkout: { select: { customer: { select: { displayName: true } } } },
          missions: { orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }], take: 1, select: { status: true } },
        } },
      },
    }) : [];
    const funds = escrow ? await tx.orderEscrow.groupBy({
      by: ['currency','state'], where: { state: { in: ['HELD','DISPUTED'] } },
      _sum: { gross: true, deliveryFee: true },
    }) : [];
    return {
      ordersToday: activity ? activity[activity.length - 1].orders : null,
      activity,
      recentOrders: orders ? recent.map(r => ({
        id: r.order.id, reference: r.order.reference, allocatedAt: r.allocatedAt,
        buyer: can(user, 'customers.read') ? r.order.checkout.customer.displayName : null,
        currency: r.currency, total: (r.gross + r.deliveryFee).toString(),
        preparation: r.order.preparation?.status ?? 'PENDING',
        delivery: missions ? r.order.missions[0]?.status ?? 'UNASSIGNED' : null,
      })) : null,
      protectedFunds: escrow ? currencies.map(currency => {
        const sum = (state: string) => {
          const row = funds.find(f => f.currency === currency && f.state === state);
          return (row?._sum.gross ?? 0n) + (row?._sum.deliveryFee ?? 0n);
        };
        const held = sum('HELD'), disputed = sum('DISPUTED');
        return { currency, held: String(held), disputed: String(disputed), total: String(held + disputed) };
      }) : null,
      deliveries: missions ? await tx.riderMission.count({
        where: { status: 'DELIVERED', closedAt: { gte: p.start, lte: p.asOf } },
      }) : null,
      openDisputes: disputes ? await tx.disputeCase.count({ where: { status: 'OPEN' } }) : null,
    };
  }

  private async farmer(tx: Tx, id: string, p: Period) {
    const accounts = await tx.ledgerAccount.findMany({
      where: { ownerId: id, kind: { in: [...WALLET_KINDS] } },
    });
    const rows = await tx.$queryRaw<{ day: string; currency: string; gross: string; net: string }[]>`
      SELECT to_char(e."settledAt" + interval '1 hour', 'YYYY-MM-DD') AS day, e.currency,
        SUM(e.gross)::text AS gross, SUM(e.net)::text AS net
      FROM order_escrows e JOIN farmer_orders o ON o.id=e."orderId"
      WHERE o."farmerId"=${id} AND e.state='RELEASED' AND e."settledAt" BETWEEN ${p.start} AND ${p.asOf}
      GROUP BY 1,2`;
    const where = { order: { farmerId: id }, allocatedAt: { gte: p.today, lte: p.asOf } };
    const recent = await tx.orderEscrow.findMany({
      where, orderBy: [{ allocatedAt: 'desc' }, { orderId: 'desc' }], take: 10,
      select: { orderId: true, currency: true, gross: true, state: true, allocatedAt: true,
        order: { select: { reference: true, preparation: { select: { status: true } } } } },
    });
    return {
      ordersToday: await tx.orderEscrow.count({ where }),
      recentOrders: recent.map(r => ({
        id: r.orderId, reference: r.order.reference, currency: r.currency, gross: String(r.gross),
        allocatedAt: r.allocatedAt, state: r.state, preparation: r.order.preparation?.status ?? 'PENDING',
      })),
      balances: currencies.map(currency => ({ currency, ...walletAmounts(accounts
        .filter(a => a.currency === currency).map(a => ({
          kind: a.kind, balance: naturalBalance(a.normalSide, BigInt(a.debitTotal.toFixed(0)), BigInt(a.creditTotal.toFixed(0))),
        }))) })),
      sales: currencies.map(currency => {
        const daily = p.labels.map(day => {
          const row = rows.find(r => r.day === day && r.currency === currency);
          return { day, gross: row?.gross ?? '0', net: row?.net ?? '0' };
        });
        return { currency, daily,
          gross: String(daily.reduce((n, d) => n + BigInt(d.gross), 0n)),
          net: String(daily.reduce((n, d) => n + BigInt(d.net), 0n)) };
      }),
    };
  }

  private async rider(tx: Tx, id: string, p: Period) {
    const rows = await tx.$queryRaw<{ currency: string; total: string; paid: string }[]>`
      SELECT e.currency, SUM(e.amount)::text AS total,
        COALESCE(SUM(e.amount) FILTER (WHERE l."missionId" IS NOT NULL),0)::text AS paid
      FROM rider_earnings e LEFT JOIN rider_settlement_lines l ON l."missionId"=e."missionId"
      WHERE e."riderId"=${id} AND e."earnedAt" BETWEEN ${p.start} AND ${p.asOf}
      GROUP BY e.currency`;
    const recent = await tx.$queryRaw<{
      missionId: string; reference: string; amount: string; currency: string; earnedAt: Date; paid: boolean;
    }[]>`
      SELECT e."missionId", o.reference, e.amount::text AS amount, e.currency, e."earnedAt",
        (l."missionId" IS NOT NULL) AS paid
      FROM rider_earnings e JOIN rider_missions m ON m.id=e."missionId"
      JOIN farmer_orders o ON o.id=m."orderId"
      LEFT JOIN rider_settlement_lines l ON l."missionId"=e."missionId"
      WHERE e."riderId"=${id} AND m."riderId"=${id} AND e."earnedAt" BETWEEN ${p.start} AND ${p.asOf}
      ORDER BY e."earnedAt" DESC, e."missionId" DESC LIMIT 10`;
    return {
      recent,
      earnings: currencies.map(currency => {
        const row = rows.find(r => r.currency === currency);
        const total = row?.total ?? '0', paid = row?.paid ?? '0';
        return { currency, total, paid, pending: String(BigInt(total) - BigInt(paid)) };
      }),
    };
  }
}
