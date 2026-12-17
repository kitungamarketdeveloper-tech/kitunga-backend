import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { authorizeTracking } from './tracking-access';
import { TRACKING_STATES, trackingFresh, trackingView } from './tracking.policy';

export const FLEET_PAGE_SIZE = 200;
export const FLEET_STREAM_LIMIT = 1000;

const fleetSelect = {
  id: true,
  reference: true,
  status: true,
  riderId: true,
  zoneCode: true,
  assignedAt: true,
  orderId: true,
  currentOperation: { select: { userId: true } },
  rider: { select: { active: true, role: true } },
  order: {
    select: {
      preparation: { select: { status: true } },
      checkout: { select: { status: true } },
    },
  },
  trackingPoints: {
    orderBy: { observedAt: 'desc' },
    take: 1,
    select: { latitude: true, longitude: true, accuracy: true, observedAt: true, receivedAt: true },
  },
} satisfies Prisma.RiderMissionSelect;

type FleetRow = Prisma.RiderMissionGetPayload<{ select: typeof fleetSelect }>;

function project(mission: FleetRow, now: Date) {
  const eligible =
    mission.order.checkout.status === 'PAID_ESCROW' &&
    mission.order.preparation?.status === 'READY' &&
    mission.currentOperation?.userId === mission.riderId &&
    mission.rider.active &&
    mission.rider.role === 'RIDER' &&
    TRACKING_STATES.includes(mission.status);
  const point = eligible ? mission.trackingPoints[0] : undefined;
  const live = !!point && trackingFresh(point, now);
  return {
    id: mission.id,
    reference: mission.reference,
    status: mission.status,
    riderId: mission.riderId,
    zoneCode: mission.zoneCode,
    assignedAt: mission.assignedAt,
    orderId: mission.orderId,
    location: live && point ? trackingView(point, false) : null,
    locationStatus: live ? 'LIVE' as const : point ? 'STALE' as const : 'UNAVAILABLE' as const,
    lastObservedAt: point?.observedAt ?? null,
  };
}

@Injectable()
export class FleetTrackingService {
  constructor(private readonly db: PrismaService) {}

  page(identity: AuthRequest['identity'], after?: string) {
    return this.read(identity, FLEET_PAGE_SIZE, after, true);
  }

  /** Bound the websocket payload. A continuation cursor explicitly signals incomplete coverage. */
  stream(identity: AuthRequest['identity'], audit: boolean) {
    return this.read(identity, FLEET_STREAM_LIMIT, undefined, audit);
  }

  private read(identity: AuthRequest['identity'], limit: number, after: string | undefined, audit: boolean) {
    return this.db.$transaction(async tx => {
      await authorizeTracking(tx, identity, 'ADMIN');
      const rows = await tx.riderMission.findMany({
        where: { closedAt: null, ...(after ? { id: { gt: after } } : {}) },
        orderBy: { id: 'asc' },
        take: limit + 1,
        select: fleetSelect,
      });
      if (audit) {
        await tx.accessAudit.create({
          data: {
            actorId: identity.userId,
            targetId: identity.userId,
            action: 'MISSION_TRACKING_FLEET_READ',
            details: { limit },
          },
        });
      }
      const asOf = new Date();
      const page = rows.slice(0, limit);
      return {
        asOf,
        items: page.map(mission => project(mission, asOf)),
        nextAfter: rows.length > limit ? page[page.length - 1].id : null,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
