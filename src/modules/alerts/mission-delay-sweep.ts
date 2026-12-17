import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import type { SweepResult } from './gps-signal-sweep';

export const MISSION_DELAY_INTERVAL_MS = 60_000;
type Targets = { pickup?: number; delivery?: number };

/** Internal operational thresholds, never Google ETA or a contractual SLA.
 * One alert per immutable departure event. Existing alerts keep their original deadline.
 */
export class MissionDelaySweep {
  constructor(private readonly db: PrismaService, private readonly targets: Targets,
    private readonly clock: () => Date = () => new Date()) {
    for (const value of [targets.pickup,targets.delivery]) {
      if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > 1440)) throw new Error('Invalid mission target');
    }
  }

  sweep() {
    return this.db.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<{acquired:boolean}[]>`
        SELECT pg_try_advisory_xact_lock(724133, 3) AS acquired
      `;
      if (!lock?.acquired) return {opened:0,closed:0};
      const now = this.clock();
      const [result] = await tx.$queryRaw<SweepResult[]>(Prisma.sql`
        WITH legs AS MATERIALIZED (
          SELECT m.id AS "missionId", e.id AS "sourceId", e."createdAt" AS "startedAt",
            CASE m.status WHEN 'EN_ROUTE_PICKUP' THEN 'PICKUP_DELAY' ELSE 'DELIVERY_DELAY' END AS source,
            CASE m.status WHEN 'EN_ROUTE_PICKUP' THEN ${this.targets.pickup ?? null}::integer
              ELSE ${this.targets.delivery ?? null}::integer END AS minutes
          FROM rider_missions m
          JOIN mission_events e ON e."missionId"=m.id AND e.revision=m.revision
            AND e.action=CASE m.status WHEN 'EN_ROUTE_PICKUP' THEN 'START_PICKUP'
              WHEN 'IN_TRANSIT' THEN 'START_DELIVERY' END
          WHERE m."closedAt" IS NULL AND m.status IN ('EN_ROUTE_PICKUP','IN_TRANSIT')
        ), due AS (
          SELECT *, "startedAt" + minutes * INTERVAL '1 minute' AS deadline
          FROM legs WHERE minutes IS NOT NULL
        ), closed AS (
          UPDATE admin_alerts a SET status='CLOSED',"closedAt"=GREATEST(${now},a."createdAt")
          WHERE a.source IN ('PICKUP_DELAY','DELIVERY_DELAY') AND a.status IN ('OPEN','ACKNOWLEDGED')
            AND NOT EXISTS (SELECT 1 FROM legs l WHERE l.source=a.source
              AND l."sourceId"=a."sourceId" AND l."missionId"=a."missionId")
          RETURNING id
        ), opened AS (
          INSERT INTO admin_alerts (source,"sourceId","missionId","deadlineAt",priority,"createdAt")
          SELECT source,"sourceId","missionId",deadline,2,${now}
          FROM due WHERE deadline <= ${now}
          ON CONFLICT (source,"sourceId") DO NOTHING
          RETURNING id
        )
        SELECT (SELECT count(*)::int FROM opened) AS opened,
               (SELECT count(*)::int FROM closed) AS closed
      `);
      return result ?? {opened:0,closed:0};
    },{timeout:20_000});
  }
}
