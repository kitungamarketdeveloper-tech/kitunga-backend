import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SupportService } from './support.service';
import { nextStatus } from './support.policy';

const identity = { userId: 'owner', sessionId: 'session', role: 'CUSTOMER', phone: '' };
const dto = { action: 'REPLY', body: 'Merci', version: 1 };
function setup(role = 'CUSTOMER', permissions: string[] = [], mfa = true) {
  const tx = {
    session: { findUnique: jest.fn().mockResolvedValue({
      userId: identity.userId, expiresAt: new Date(Date.now() + 60000), mfaVerifiedAt: mfa ? new Date() : null,
      user: { role, active: true, superAdmin: false, permissions: permissions.map(permission => ({ permission })) },
    }) },
    supportTicket: {
      findFirst: jest.fn().mockResolvedValue({ status: 'OPEN', version: 1 }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    supportEvent: { create: jest.fn().mockResolvedValue({ version: 2 }) },
  };
  const db = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  return { tx, service: new SupportService(db as unknown as PrismaService), actor: { ...identity, role } };
}

it('reserves resolution for staff and reopening for the requester', () => {
  expect(nextStatus('OPEN', 'RESOLVE', false)).toBeNull();
  expect(nextStatus('OPEN', 'RESOLVE', true)).toBe('RESOLVED');
  expect(nextStatus('RESOLVED', 'REOPEN', true)).toBeNull();
  expect(nextStatus('RESOLVED', 'REOPEN', false)).toBe('OPEN');
  expect(nextStatus('CLOSED', 'REOPEN', false)).toBeNull();
});

it.each(['CUSTOMER', 'RIDER', 'FARMER'])('scopes writes to the %s owner', async role => {
  const { tx, service, actor } = setup(role);
  tx.supportTicket.findFirst.mockResolvedValue(null);
  await expect(service.append(actor, 'other', dto)).rejects.toThrow(NotFoundException);
  expect(tx.supportTicket.findFirst).toHaveBeenCalledWith({ where: { id: 'other', ownerId: 'owner' } });
  expect(tx.supportEvent.create).not.toHaveBeenCalled();
});

it('requires both permissions and MFA for staff replies', async () => {
  for (const permissions of [[], ['support.read'], ['support.manage'], ['support.read', 'support.manage']]) {
    const { service, actor } = setup('ADMIN', permissions, permissions.length < 2);
    await expect(service.append(actor, 'id', dto)).rejects.toThrow(ForbiddenException);
  }
});

it('does not append an event after a concurrent write', async () => {
  const { tx, service, actor } = setup();
  tx.supportTicket.updateMany.mockResolvedValue({ count: 0 });
  await expect(service.append(actor, 'id', dto)).rejects.toThrow(ConflictException);
  expect(tx.supportEvent.create).not.toHaveBeenCalled();
});

it('moves a ticket to the requester after a staff reply', async () => {
  const { service, actor } = setup('ADMIN', ['support.read', 'support.manage']);
  await expect(service.append(actor, 'id', dto)).resolves.toMatchObject({ status: 'WAITING_USER', version: 2 });
});
