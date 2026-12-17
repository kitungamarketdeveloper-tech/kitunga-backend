import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import { FleetTrackingService, FLEET_PAGE_SIZE, FLEET_STREAM_LIMIT } from './fleet-tracking.service';

describe('Fleet supervision', () => {
  const identity = { userId: 'admin', sessionId: 'session', role: 'ADMIN', phone: '+243812345678' };
  function fixture() {
    const now = Date.now();
    const session = {
      userId: identity.userId,
      revokedAt: null as Date | null,
      expiresAt: new Date(now + 60_000),
      mfaVerifiedAt: new Date(now),
      user: {
        active: true, role: 'ADMIN', superAdmin: false,
        permissions: [{ permission: 'missions.read' }, { permission: 'riders.location.read' }],
      },
    };
    const point = { latitude: -4.32, longitude: 15.31, accuracy: 10,
      observedAt: new Date(now), receivedAt: new Date(now) };
    const mission = {
      id: 'm', reference: 'KTM1', status: 'IN_TRANSIT', riderId: 'r',
      zoneCode: 'KIN', assignedAt: new Date(now), orderId: 'order',
      currentOperation: { userId: 'r' },
      rider: { active: true, role: 'RIDER' },
      order: { preparation: { status: 'READY' }, checkout: { status: 'PAID_ESCROW' } },
      trackingPoints: [point],
    };
    const tx = {
      session: { findUnique: jest.fn().mockResolvedValue(session) },
      riderMission: { findMany: jest.fn().mockResolvedValue([mission]) },
      accessAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const db = { $transaction: jest.fn(async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx)) };
    return { service: new FleetTrackingService(db as unknown as PrismaService), tx, session, mission, point };
  }

  it('projects only current eligible GPS and audits REST access', async () => {
    const { service, tx } = fixture();
    const result = await service.page(identity);
    expect(result.items[0]).toMatchObject({ reference: 'KTM1', locationStatus: 'LIVE',
      location: { latitude: -4.32, longitude: 15.31, approximate: false } });
    expect(result.items[0]).not.toHaveProperty('order');
    expect(result.items[0]).not.toHaveProperty('trackingPoints');
    expect(result.nextAfter).toBeNull();
    expect(tx.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ actorId: identity.userId, action: 'MISSION_TRACKING_FLEET_READ' }),
    }));
  });

  it('rejects missing permission, absent MFA, revoked session and non-admin before GPS query', async () => {
    const { service, tx, session } = fixture();
    session.user.permissions.pop();
    await expect(service.page(identity)).rejects.toBeInstanceOf(ForbiddenException);
    session.user.permissions.push({ permission: 'riders.location.read' });
    tx.session.findUnique.mockResolvedValue({ ...session, mfaVerifiedAt: null });
    await expect(service.page(identity)).rejects.toBeInstanceOf(ForbiddenException);
    tx.session.findUnique.mockResolvedValue({ ...session, revokedAt: new Date() });
    await expect(service.stream(identity, false)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.page({ ...identity, role: 'RIDER' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.riderMission.findMany).not.toHaveBeenCalled();
    expect(tx.accessAudit.create).not.toHaveBeenCalled();
  });

  it('hides stale points and points belonging to an ineligible mission', async () => {
    const { service, mission, point } = fixture();
    point.observedAt = new Date(Date.now() - 61_000);
    expect((await service.page(identity)).items[0]).toMatchObject({ locationStatus: 'STALE', location: null });
    mission.currentOperation.userId = 'different-rider';
    expect((await service.page(identity)).items[0]).toMatchObject({ locationStatus: 'UNAVAILABLE', location: null, lastObservedAt: null });
  });

  it('paginates REST by stable cursor and bounds larger websocket snapshots', async () => {
    const { service, tx, mission } = fixture();
    const rows = Array.from({ length: FLEET_STREAM_LIMIT + 1 }, (_, index) => ({
      ...mission, id: String(index).padStart(4, '0'),
    }));
    tx.riderMission.findMany.mockResolvedValue(rows.slice(0, FLEET_PAGE_SIZE + 1));
    const page = await service.page(identity, 'cursor');
    expect(tx.riderMission.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { closedAt: null, id: { gt: 'cursor' } },
      orderBy: { id: 'asc' }, take: FLEET_PAGE_SIZE + 1,
    }));
    expect(page.items).toHaveLength(FLEET_PAGE_SIZE);
    expect(page.nextAfter).toBe(rows[FLEET_PAGE_SIZE - 1].id);
    tx.accessAudit.create.mockClear();
    tx.riderMission.findMany.mockResolvedValue(rows);
    const stream = await service.stream(identity, false);
    expect(stream.items).toHaveLength(FLEET_STREAM_LIMIT);
    expect(stream.nextAfter).toBe(rows[FLEET_STREAM_LIMIT - 1].id);
    expect(tx.accessAudit.create).not.toHaveBeenCalled();
    await service.stream(identity, true);
    expect(tx.accessAudit.create).toHaveBeenCalledTimes(1);
  });
});
