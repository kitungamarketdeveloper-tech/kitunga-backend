import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import type { SweepResult } from './gps-signal-sweep';

export const STATIONARY_SWEEP_INTERVAL_MS = 60_000;
export const STATIONARY_DURATION_MS = 300_000;
export const STATIONARY_MAX_GAP_MS = 120_000;
export const STATIONARY_RADIUS_METERS = 50;
export const STATIONARY_MAX_ACCURACY_METERS = 25;

/**
 * An episode means that recent, continuous samples support possible immobility
 * during the current moving leg. Absence of evidence closes the episode, not
 * necessarily proof that the rider resumed moving.
 */
export class GpsStationarySweep {
  constructor(private readonly db: PrismaService, private readonly clock: () => Date = () => new Date()) {}

  sweep() {
    return this.db.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(724133, 2) AS acquired
      `;
      if (!lock?.acquired) return { opened: 0, closed: 0 };
      const now = this.clock();
      const cutoff = new Date(now.getTime() - 60_000);
      const future = new Date(now.getTime() + 15_000);
      const [result] = await tx.$queryRaw<SweepResult[]>(Prisma.sql`
        WITH candidates AS MATERIALIZED (
          SELECT m.id AS "missionId", leg."createdAt" AS "legStart",
            gps.latitude, gps.longitude, gps."observedAt" AS "anchorAt"
          FROM rider_missions m
          JOIN farmer_orders o ON o.id=m."orderId"
          JOIN checkouts c ON c.id=o."checkoutId" AND c.status='PAID_ESCROW'
          JOIN order_preparations p ON p."orderId"=o.id AND p.status='READY'
          JOIN users u ON u.id=m."riderId" AND u.active AND u.role='RIDER'
          JOIN rider_operations ro ON ro."currentMissionId"=m.id AND ro."userId"=m."riderId"
          JOIN mission_events leg ON leg."missionId"=m.id AND leg.revision=m.revision
            AND leg.action=CASE m.status WHEN 'EN_ROUTE_PICKUP' THEN 'START_PICKUP'
              WHEN 'IN_TRANSIT' THEN 'START_DELIVERY' END
          JOIN LATERAL (
            SELECT latitude,longitude,accuracy,"observedAt","receivedAt"
            FROM mission_tracking_points WHERE "missionId"=m.id
            ORDER BY "observedAt" DESC LIMIT 1
          ) gps ON true
          WHERE m."closedAt" IS NULL AND m.status IN ('EN_ROUTE_PICKUP','IN_TRANSIT')
            AND gps."receivedAt" BETWEEN ${cutoff} AND ${now}
            AND gps."observedAt" BETWEEN ${cutoff} AND ${future}
            AND gps.accuracy BETWEEN 0 AND ${STATIONARY_MAX_ACCURACY_METERS}
            AND gps."observedAt" >= leg."createdAt" + (${STATIONARY_DURATION_MS}::double precision * INTERVAL '1 millisecond')
        ), stationary AS MATERIALIZED (
          SELECT c."missionId"
          FROM candidates c
          JOIN LATERAL (
            SELECT "observedAt" AS "startAt"
            FROM mission_tracking_points
            WHERE "missionId"=c."missionId"
              AND "observedAt" >= GREATEST(c."legStart", c."anchorAt" - (${STATIONARY_DURATION_MS + STATIONARY_MAX_GAP_MS}::double precision * INTERVAL '1 millisecond'))
              AND "observedAt" <= c."anchorAt" - (${STATIONARY_DURATION_MS}::double precision * INTERVAL '1 millisecond')
            ORDER BY "observedAt" DESC LIMIT 1
          ) baseline ON true
          JOIN LATERAL (
            SELECT count(*) >= 4 AND COALESCE(bool_and(
              s.accuracy IS NOT NULL AND s.accuracy BETWEEN 0 AND ${STATIONARY_MAX_ACCURACY_METERS}
              AND s."receivedAt" <= ${now}
              AND ST_DWithin(kitunga_geography(s.longitude,s.latitude),
                kitunga_geography(c.longitude,c.latitude),${STATIONARY_RADIUS_METERS}::double precision,true)
              AND (s.previous IS NULL OR s."observedAt"-s.previous <= (${STATIONARY_MAX_GAP_MS}::double precision * INTERVAL '1 millisecond'))
            ),false) AS confirmed
            FROM (
              SELECT latitude,longitude,accuracy,"observedAt","receivedAt",
                lag("observedAt") OVER (ORDER BY "observedAt") AS previous
              FROM mission_tracking_points
              WHERE "missionId"=c."missionId"
                AND "observedAt" BETWEEN baseline."startAt" AND c."anchorAt"
            ) s
          ) evidence ON evidence.confirmed
        ), closed AS (
          UPDATE admin_alerts a SET status='CLOSED',"closedAt"=${now}
          WHERE source='GPS_STATIONARY' AND status IN ('OPEN','ACKNOWLEDGED')
            AND NOT EXISTS (SELECT 1 FROM stationary s WHERE s."missionId"=a."missionId")
          RETURNING id
        ), opened AS (
          INSERT INTO admin_alerts (source,"sourceId","missionId",priority,"createdAt")
          SELECT 'GPS_STATIONARY',gen_random_uuid()::text,"missionId",2,${now} FROM stationary
          ON CONFLICT ("missionId") WHERE source='GPS_STATIONARY' AND status IN ('OPEN','ACKNOWLEDGED') DO NOTHING
          RETURNING id
        )
        SELECT (SELECT count(*)::int FROM opened) AS opened,
               (SELECT count(*)::int FROM closed) AS closed
      `);
      return result ?? { opened: 0, closed: 0 };
    }, { timeout: 20_000 });
  }
}
