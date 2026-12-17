import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import type { TrackingScope } from './tracking.service';

/** Revalidate session and current rights inside the transaction that reads GPS data. */
export async function authorizeTracking(
  tx: Prisma.TransactionClient,
  identity: AuthRequest['identity'],
  scope: TrackingScope,
): Promise<void> {
  if (identity.role !== scope) throw new ForbiddenException();
  const session = await tx.session.findUnique({
    where: { id: identity.sessionId },
    include: { user: { include: { permissions: true, riderIdentity: true } } },
  });
  if (!session || session.userId !== identity.userId || session.revokedAt ||
      session.expiresAt <= new Date() || !session.user.active || session.user.role !== scope) {
    throw new UnauthorizedException();
  }
  if (scope === 'ADMIN' && (!session.mfaVerifiedAt ||
      !can(session.user, 'missions.read') || !can(session.user, 'riders.location.read'))) {
    throw new ForbiddenException();
  }
  if (scope === 'RIDER' && (!session.user.riderIdentity?.activatedAt || !session.user.passwordHash)) {
    throw new UnauthorizedException();
  }
}
