import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import { accessMatrix, adminSessions } from './security-view';

const identity = { userId: 'admin', sessionId: 'current', phone: '', role: 'ADMIN' };
const page = { page: 2, limit: 10, status: 'REVOKED' as const };

function fixture(...grants: string[]) {
  const actor = { active: true, role: 'ADMIN', superAdmin: false, permissions: grants.map(permission => ({ permission })) };
  const session = { userId: 'admin', user: actor, revokedAt: null as Date | null,
    expiresAt: new Date(Date.now() + 60000), mfaVerifiedAt: new Date() as Date | null };
  const tx = {
    session: {
      findUnique: jest.fn().mockResolvedValue(session),
      count: jest.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(3).mockResolvedValueOnce(11),
      findMany: jest.fn().mockResolvedValue([{ id: 'old', userId: 'a', revokedAt: new Date(0),
        expiresAt: new Date(0), user: { active: false, adminIdentity: { firstName: 'Ada', lastName: 'M.' } } }]),
    },
    loginEvent: { count: jest.fn().mockResolvedValue(2) },
  };
  const db = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;
  return { db, tx, actor, session };
}

test('reference roles do not imply a personal grant', async () => {
  const { db } = fixture('users.read','audit.read');
  const { rows } = await accessMatrix(db, identity);
  expect(rows.filter(r => r.grantedToCurrentAdmin).map(r => r.code)).toEqual(['AUDIT']);
  expect(rows.find(r => r.code === 'CATALOG')?.roles).toEqual(['ADMIN','FARMER']);
});

test('super admin does not inherit delivery OTP or customer checkout', async () => {
  const { db, actor } = fixture();
  actor.superAdmin = true;
  const { rows } = await accessMatrix(db, identity);
  expect(rows.filter(r => !r.grantedToCurrentAdmin).map(r => r.code)).toEqual(['ORDER','DELIVERY_OTP']);
});

test('requires both registry grants before reading any aggregates', async () => {
  for (const grant of ['security.read','sessions.read']) {
    const { db, tx } = fixture(grant);
    await expect(adminSessions(db, identity, page)).rejects.toThrow(ForbiddenException);
    expect(tx.session.count).not.toHaveBeenCalled();
  }
});

test('rechecks MFA and revocation within the snapshot', async () => {
  const { db, session } = fixture('users.read');
  session.mfaVerifiedAt = null;
  await expect(accessMatrix(db, identity)).rejects.toThrow(ForbiddenException);
  session.revokedAt = new Date();
  await expect(accessMatrix(db, identity)).rejects.toThrow(UnauthorizedException);
});

test('restricts the page to administrators, hides names and preserves revoked status', async () => {
  const { db, tx } = fixture('security.read','sessions.read');
  const result = await adminSessions(db, identity, page);
  const query = tx.session.findMany.mock.calls[0][0];
  expect(query.where).toEqual({ user: { role: 'ADMIN' }, revokedAt: { not: null } });
  expect(query.skip).toBe(10);
  expect(query.select.user.select.adminIdentity).toBe(false);
  expect(result.items[0].currentAdminName).toBeNull();
  expect(result.items[0].status).toBe('REVOKED');
  expect(result.items[0]).not.toHaveProperty('user');
  expect(result.summary.asOf.getTime() - result.summary.since.getTime()).toBe(86400000);
  expect(result.summary.failedLogins24h).toBe(2);
  expect(result.total).toBe(11);
});

test('shows names only with directory access', async () => {
  const { db } = fixture('security.read','sessions.read','users.read');
  const result = await adminSessions(db, identity, page);
  expect(result.items[0].currentAdminName).toBe('Ada M.');
});
