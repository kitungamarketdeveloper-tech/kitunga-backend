import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { GoogleRoutesService } from './google-routes.service';
import { authorizeTracking } from './tracking-access';
import { TRACKING_STATES, routingTarget, trackingFresh, validPoint } from './tracking.policy';

type Identity = AuthRequest['identity'];

@Injectable()
export class MissionRouteService {
  constructor(
    private readonly db: PrismaService,
    private readonly google: GoogleRoutesService,
    private readonly rate: AuthRateLimit,
  ) {}

  private read(identity: Identity, id: string, audit: boolean) {
    return this.db.$transaction(async tx => {
      await authorizeTracking(tx, identity, 'ADMIN');
      const mission = await tx.riderMission.findUnique({
        where: { id },
        select: {
          id: true, status: true, revision: true, closedAt: true, riderId: true,
          currentOperation: { select: { userId: true } },
          rider: { select: { active: true, role: true } },
          order: { select: {
            pickupSnapshot: true,
            preparation: { select: { status: true } },
            checkout: { select: { status: true, deliverySnapshot: true } },
          } },
          trackingPoints: {
            orderBy: { observedAt: 'desc' }, take: 1,
            select: { latitude: true, longitude: true, accuracy: true, observedAt: true, receivedAt: true },
          },
        },
      });
      if (!mission) throw new NotFoundException();
      if (audit) await tx.accessAudit.create({ data: {
        actorId: identity.userId, targetId: id, action: 'MISSION_ROUTE_READ', details: {},
      } });
      const targetType = routingTarget(mission.status);
      const target = targetType === 'PICKUP' ? mission.order.pickupSnapshot :
        targetType === 'DELIVERY' ? mission.order.checkout.deliverySnapshot : null;
      const point = mission.trackingPoints[0];
      if (mission.closedAt || !TRACKING_STATES.includes(mission.status) ||
          mission.order.checkout.status !== 'PAID_ESCROW' ||
          mission.order.preparation?.status !== 'READY' ||
          mission.currentOperation?.userId !== mission.riderId ||
          !mission.rider.active || mission.rider.role !== 'RIDER' ||
          !targetType || !validPoint(target) || !point || !trackingFresh(point, new Date())) return null;
      return { revision: mission.revision, targetType, target, point };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async compute(identity: Identity, missionId: string) {
    const initial = await this.read(identity, missionId, true);
    if (!initial) return { status: 'UNAVAILABLE' as const, reason: 'NO_FRESH_ROUTE_TARGET' as const, route: null };
    if (!this.google.enabled) return { status: 'UNAVAILABLE' as const, reason: 'PROVIDER_DISABLED' as const, route: null };
    // Charged requests are explicitly bounded and never triggered by the fleet socket.
    await this.rate.check('google-route-user', identity.userId, 6, 60);
    await this.rate.check('google-route-project-minute', 'kitunga', 30, 60);
    await this.rate.check('google-route-project-day', 'kitunga', 1000, 86_400);
    const route = await this.google.compute(initial.point, initial.target);
    if (!route) return { status: 'UNAVAILABLE' as const, reason: 'PROVIDER_UNAVAILABLE' as const, route: null };

    // Recheck the session, permissions and mission eligibility after the external request.
    const latest = await this.read(identity, missionId, false);
    if (!latest || latest.revision !== initial.revision ||
        latest.targetType !== initial.targetType ||
        latest.target.latitude !== initial.target.latitude ||
        latest.target.longitude !== initial.target.longitude ||
        !trackingFresh(initial.point, new Date())) {
      return { status: 'UNAVAILABLE' as const, reason: 'MISSION_CHANGED' as const, route: null };
    }
    return {
      status: 'AVAILABLE' as const, missionId, targetType: initial.targetType,
      originObservedAt: initial.point.observedAt, route: {
        ...route, estimatedArrivalAt: new Date(Date.parse(route.calculatedAt) + route.durationSeconds * 1000),
      },
    };
  }
}
