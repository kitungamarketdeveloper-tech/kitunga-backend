import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import type { AuthRateLimit } from '../auth/rate-limit.service';
import type { GoogleRoutesService } from './google-routes.service';
import { MissionRouteService } from './mission-route.service';

describe('Admin mission route', () => {
  const identity = { userId: 'admin', sessionId: 'session', role: 'ADMIN', phone: '+243812345678' };
  function fixture() {
    const now = new Date();
    const session = {
      userId: identity.userId, revokedAt: null as Date | null,
      expiresAt: new Date(now.getTime() + 60_000), mfaVerifiedAt: now,
      user: { role: 'ADMIN', active: true, superAdmin: false,
        permissions: [{ permission: 'missions.read' }, { permission: 'riders.location.read' }] },
    };
    const point = { latitude: -4.3, longitude: 15.3, accuracy: 8, observedAt: now, receivedAt: now };
    const mission = {
      id: 'mission', status: 'IN_TRANSIT', revision: 3, closedAt: null as Date | null, riderId: 'rider',
      currentOperation: { userId: 'rider' }, rider: { active: true, role: 'RIDER' },
      order: {
        pickupSnapshot: { latitude: -4.2, longitude: 15.2 },
        preparation: { status: 'READY' },
        checkout: { status: 'PAID_ESCROW', deliverySnapshot: { latitude: -4.4, longitude: 15.4 } },
      },
      trackingPoints: [point],
    };
    const route = { provider: 'GOOGLE_ROUTES', travelMode: 'DRIVE', roadDistanceMeters: 2000,
      durationSeconds: 120, encodedPolyline: '_p~iF~ps|U', calculatedAt: now.toISOString() };
    const tx = {
      session: { findUnique: jest.fn().mockResolvedValue(session) },
      riderMission: { findUnique: jest.fn().mockResolvedValue(mission) },
      accessAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const db = { $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx) };
    const google = { enabled: true, compute: jest.fn().mockResolvedValue(route) };
    const rate = { check: jest.fn().mockResolvedValue(undefined) };
    const service = new MissionRouteService(db as unknown as PrismaService,
      google as unknown as GoogleRoutesService, rate as unknown as AuthRateLimit);
    return { service, tx, session, mission, point, google, rate, route };
  }

  it('uses the authorized mission origin and destination with bounded billable requests', async () => {
    const { service, google, mission, point, rate, tx, route } = fixture();
    const result = await service.compute(identity, mission.id);
    expect(result).toMatchObject({ status: 'AVAILABLE', missionId: mission.id, targetType: 'DELIVERY',
      route: { ...route, estimatedArrivalAt: new Date(Date.parse(route.calculatedAt) + 120_000) } });
    expect(google.compute).toHaveBeenCalledWith(point, mission.order.checkout.deliverySnapshot);
    expect(rate.check).toHaveBeenCalledWith('google-route-user', identity.userId, 6, 60);
    expect(rate.check).toHaveBeenCalledWith('google-route-project-minute', 'kitunga', 30, 60);
    expect(rate.check).toHaveBeenCalledWith('google-route-project-day', 'kitunga', 1000, 86_400);
    expect(tx.accessAudit.create).toHaveBeenCalledTimes(1);
    expect(tx.session.findUnique).toHaveBeenCalledTimes(2);
  });

  it('selects pickup during collection and never routes stale or closed missions', async () => {
    const { service, google, mission, point } = fixture();
    mission.status = 'EN_ROUTE_PICKUP';
    expect(await service.compute(identity, mission.id)).toMatchObject({ targetType: 'PICKUP' });
    expect(google.compute).toHaveBeenCalledWith(point, mission.order.pickupSnapshot);
    google.compute.mockClear();
    point.observedAt = new Date(Date.now() - 61_000);
    expect(await service.compute(identity, mission.id)).toMatchObject({ status: 'UNAVAILABLE', route: null });
    point.observedAt = new Date();
    mission.closedAt = new Date();
    expect(await service.compute(identity, mission.id)).toMatchObject({ status: 'UNAVAILABLE', route: null });
    expect(google.compute).not.toHaveBeenCalled();
  });

  it('does not charge unauthorized or unconfigured calls', async () => {
    const { service, google, rate, session, mission } = fixture();
    session.user.permissions.pop();
    await expect(service.compute(identity, mission.id)).rejects.toBeInstanceOf(ForbiddenException);
    session.user.permissions.push({ permission: 'riders.location.read' });
    google.enabled = false;
    expect(await service.compute(identity, mission.id)).toMatchObject({ reason: 'PROVIDER_DISABLED', route: null });
    expect(rate.check).not.toHaveBeenCalled();
    expect(google.compute).not.toHaveBeenCalled();
  });

  it('drops a provider result after mission change or session revocation', async () => {
    const { service, google, mission, session, route } = fixture();
    google.compute.mockImplementationOnce(async () => { mission.revision++; return route; });
    expect(await service.compute(identity, mission.id)).toMatchObject({ reason: 'MISSION_CHANGED', route: null });
    google.compute.mockImplementationOnce(async () => { session.revokedAt = new Date(); return route; });
    await expect(service.compute(identity, mission.id)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
