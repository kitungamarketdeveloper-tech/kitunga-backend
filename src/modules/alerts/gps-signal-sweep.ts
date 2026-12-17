import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { TRACKING_STATES } from '../orders/tracking.policy';

export const GPS_SWEEP_INTERVAL_MS = 60_000;
export const GPS_CONFIRM_MS = 120_000;
const MAX_SCAN_GAP_MS = 120_000;

export type SweepResult = { opened: number; closed: number };

/** One transaction and one database-wide lock; no external provider or coordinates persisted in alerts. */
export class GpsSignalSweep {
  constructor(private readonly db: PrismaService) {}

  sweep() {
    return this.db.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(724133, 1) AS acquired
      `;
      if (!lock?.acquired) return { opened: 0, closed: 0 };
      const now = new Date();
      const cutoff = new Date(now.getTime() - 60_000);
      const future = new Date(now.getTime() + 15_000);
      const confirm = new Date(now.getTime() - GPS_CONFIRM_MS);
      const gap = new Date(now.getTime() - MAX_SCAN_GAP_MS);

      const [result] = await tx.$queryRaw<SweepResult[]>(Prisma.sql`
        WITH unhealthy AS MATERIALIZED (
          SELECT m.id AS "missionId"
          FROM rider_missions m
          JOIN farmer_orders o ON o.id=m."orderId"
          JOIN checkouts c ON c.id=o."checkoutId" AND c.status='PAID_ESCROW'
          JOIN order_preparations p ON p."orderId"=o.id AND p.status='READY'
          JOIN users u ON u.id=m."riderId" AND u.active AND u.role='RIDER'
          JOIN rider_operations ro ON ro."currentMissionId"=m.id AND ro."userId"=m."riderId"
          LEFT JOIN LATERAL (
            SELECT id,latitude,longitude,"observedAt","receivedAt"
            FROM mission_tracking_points WHERE "missionId"=m.id
            ORDER BY "observedAt" DESC LIMIT 1
          ) gps ON true
          WHERE m."closedAt" IS NULL AND m.status IN (${Prisma.join(TRACKING_STATES)})
            AND (gps.id IS NULL OR NOT (
              gps.latitude BETWEEN -90 AND 90 AND gps.longitude BETWEEN -180 AND 180
              AND gps."receivedAt" BETWEEN ${cutoff} AND ${now}
              AND gps."observedAt" BETWEEN ${cutoff} AND ${future}
            ))
        ), cleared AS (
          DELETE FROM gps_signal_watch w
          WHERE NOT EXISTS (SELECT 1 FROM unhealthy u WHERE u."missionId"=w."missionId")
          RETURNING w."missionId"
        ), watched AS (
          INSERT INTO gps_signal_watch ("missionId","firstSeenAt","lastSeenAt")
          SELECT "missionId",${now},${now} FROM unhealthy
          ON CONFLICT ("missionId") DO UPDATE
          SET "firstSeenAt"=CASE
            WHEN gps_signal_watch."lastSeenAt" < ${gap}
              OR gps_signal_watch."lastSeenAt" > ${now}
              THEN EXCLUDED."firstSeenAt"
            ELSE gps_signal_watch."firstSeenAt" END,
            "lastSeenAt"=EXCLUDED."lastSeenAt"
          RETURNING "missionId","firstSeenAt"
        ), closed AS (
          UPDATE admin_alerts a SET status='CLOSED',"closedAt"=${now}
          WHERE source='GPS_SIGNAL' AND status IN ('OPEN','ACKNOWLEDGED')
            AND NOT EXISTS (SELECT 1 FROM unhealthy u WHERE u."missionId"=a."missionId")
          RETURNING id
        ), opened AS (
          INSERT INTO admin_alerts (source,"sourceId","missionId",priority,"createdAt")
          SELECT 'GPS_SIGNAL',gen_random_uuid()::text,w."missionId",2,${now}
          FROM watched w WHERE w."firstSeenAt" <= ${confirm}
          ON CONFLICT ("missionId") WHERE source='GPS_SIGNAL' AND status IN ('OPEN','ACKNOWLEDGED') DO NOTHING
          RETURNING id
        )
        SELECT (SELECT count(*)::int FROM opened) AS opened,
               (SELECT count(*)::int FROM closed) AS closed
      `);
      return result ?? { opened: 0, closed: 0 };
    }, { timeout: 20_000 });
  }
}
