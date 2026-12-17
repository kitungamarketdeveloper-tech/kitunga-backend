import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { authorizeTracking } from './tracking-access';
import { TRACKING_STATES } from './tracking.policy';

type Counts = { total: number; live: number; stale: number; missing: number; notExpected: number; attention: number };
type Zone = Counts & { zone: string };
type Row = Omit<Zone, 'attention'>;

export function summarizeFleet(rows: Row[]) {
  const totals: Counts = { total: 0, live: 0, stale: 0, missing: 0, notExpected: 0, attention: 0 };
  const zones = rows.map(row => {
    const zone: Zone = { ...row, attention: row.stale + row.missing };
    for (const key of Object.keys(totals) as Array<keyof Counts>) totals[key] += zone[key];
    return zone;
  }).sort((a,b) => b.attention - a.attention || a.zone.localeCompare(b.zone));
  return { ...totals, zones };
}

/** Use exactly the tracking eligibility and freshness rules, without returning GPS coordinates. */
export async function fleetSummaryRows(tx: Prisma.TransactionClient, now: Date): Promise<Row[]> {
  const cutoff = new Date(now.getTime() - 60_000);
  const future = new Date(now.getTime() + 15_000);
  return tx.$queryRaw<Row[]>(Prisma.sql`
    WITH signals AS (
      SELECT m."zoneCode" AS zone,
        CASE
          WHEN m.status NOT IN (${Prisma.join(TRACKING_STATES)}) THEN 'NOT_EXPECTED'
          WHEN c.status <> 'PAID_ESCROW' OR p.status IS DISTINCT FROM 'READY'
            OR ro."userId" IS DISTINCT FROM m."riderId" OR NOT u.active OR u.role <> 'RIDER'
            OR gps.id IS NULL THEN 'MISSING'
          WHEN gps.latitude BETWEEN -90 AND 90 AND gps.longitude BETWEEN -180 AND 180
            AND gps."receivedAt" BETWEEN ${cutoff} AND ${now}
            AND gps."observedAt" BETWEEN ${cutoff} AND ${future} THEN 'LIVE'
          ELSE 'STALE'
        END AS signal
      FROM rider_missions m
      JOIN farmer_orders o ON o.id = m."orderId"
      JOIN checkouts c ON c.id = o."checkoutId"
      JOIN users u ON u.id = m."riderId"
      LEFT JOIN order_preparations p ON p."orderId" = o.id
      LEFT JOIN rider_operations ro ON ro."currentMissionId" = m.id
      LEFT JOIN LATERAL (
        SELECT id, latitude, longitude, "observedAt", "receivedAt"
        FROM mission_tracking_points
        WHERE "missionId" = m.id
        ORDER BY "observedAt" DESC LIMIT 1
      ) gps ON true
      WHERE m."closedAt" IS NULL
    )
    SELECT zone, count(*)::int AS total,
      count(*) FILTER (WHERE signal = 'LIVE')::int AS live,
      count(*) FILTER (WHERE signal = 'STALE')::int AS stale,
      count(*) FILTER (WHERE signal = 'MISSING')::int AS missing,
      count(*) FILTER (WHERE signal = 'NOT_EXPECTED')::int AS "notExpected"
    FROM signals GROUP BY zone
  `);
}

@Injectable()
export class FleetSummaryService {
  constructor(private readonly db: PrismaService) {}

  summary(identity: AuthRequest['identity']) {
    return this.db.$transaction(async tx => {
      await authorizeTracking(tx, identity, 'ADMIN');
      const asOf = new Date();
      const rows = await fleetSummaryRows(tx, asOf);
      await tx.accessAudit.create({ data: {
        actorId: identity.userId, targetId: identity.userId,
        action: 'MISSION_TRACKING_FLEET_SUMMARY_READ', details: {},
      } });
      return { asOf, ...summarizeFleet(rows) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
