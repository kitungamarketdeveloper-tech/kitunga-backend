import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { sessionStatus } from '../auth/session.policy';
import { can, type Permission, type Principal, type Role } from '../roles/permissions';
import type { SessionQueryDto } from './users.dto';

type Identity = AuthRequest['identity'];
type Rule = { code: string; label: string; roles: Role[]; adminPermission?: Permission };
const rules: Rule[] = [
  { code: 'KYC_REVIEW', label: 'Valider ou rejeter un dossier KYC', roles: ['ADMIN'], adminPermission: 'kyc.review' },
  { code: 'CATALOG', label: 'Gérer le catalogue', roles: ['ADMIN','FARMER'], adminPermission: 'catalog.manage' },
  { code: 'ORDER', label: 'Passer une commande', roles: ['CUSTOMER'] },
  { code: 'MISSIONS', label: 'Voir les missions', roles: ['ADMIN','RIDER'], adminPermission: 'missions.read' },
  { code: 'DELIVERY_OTP', label: 'Saisir le code OTP de livraison', roles: ['RIDER'] },
  { code: 'AUDIT', label: 'Consulter le journal d’audit', roles: ['ADMIN'], adminPermission: 'audit.read' },
  { code: 'CATEGORIES', label: 'Gérer les catégories', roles: ['ADMIN'], adminPermission: 'catalog.manage' },
  { code: 'COMMISSIONS', label: 'Gérer les règles de commission', roles: ['ADMIN'], adminPermission: 'commissions.manage' },
  { code: 'WITHDRAWALS', label: 'Gérer les règles de retrait', roles: ['ADMIN'], adminPermission: 'withdrawal.rules.manage' },
];

export function referenceMatrix(user: Principal) {
  return {
    roles: [
      { code: 'ADMIN', label: 'Administrateur' }, { code: 'FARMER', label: 'Producteur' },
      { code: 'CUSTOMER', label: 'Acheteur' }, { code: 'RIDER', label: 'Livreur' },
    ],
    rows: rules.map(rule => ({
      ...rule, grantedToCurrentAdmin: !!rule.adminPermission && can(user, rule.adminPermission),
    })),
  };
}

function withAdmin<T>(db: PrismaService, i: Identity, required: Permission[],
  read: (tx: Prisma.TransactionClient, user: Principal, verified: Date, now: Date) => Promise<T>) {
  return db.$transaction(async tx => {
    const session = await tx.session.findUnique({
      where: { id: i.sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true, mfaVerifiedAt: true,
        user: { select: { role: true, active: true, superAdmin: true, permissions: { select: { permission: true } } } } },
    });
    const now = new Date();
    if (!session || session.userId !== i.userId || session.revokedAt || session.expiresAt <= now
      || !session.user.active || session.user.role !== i.role) throw new UnauthorizedException();
    if (!session.mfaVerifiedAt || !required.every(p => can(session.user, p))) throw new ForbiddenException();
    return read(tx, session.user, session.mfaVerifiedAt, now);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function accessMatrix(db: PrismaService, identity: Identity) {
  return withAdmin(db, identity, ['users.read'], async (_, user) => referenceMatrix(user));
}

export function adminSessions(db: PrismaService, identity: Identity, q: SessionQueryDto) {
  return withAdmin(db, identity, ['security.read','sessions.read'], async (tx, user, mfaVerifiedAt, now) => {
    const since = new Date(now.getTime() - 86400000);
    const active = { revokedAt: null, expiresAt: { gt: now } };
    const where: Prisma.SessionWhereInput = {
      user: { role: 'ADMIN' },
      ...(q.status === 'REVOKED' ? { revokedAt: { not: null } }
        : q.status === 'EXPIRED' ? { revokedAt: null, expiresAt: { lte: now } }
        : q.status === 'ACTIVE' ? active : {}),
    };
    const activeSessions = await tx.session.count({ where: { user: { role: 'ADMIN' }, ...active } });
    const verifiedActiveSessions = await tx.session.count({
      where: { user: { role: 'ADMIN', active: true }, mfaVerifiedAt: { not: null }, ...active },
    });
    const failedLogins24h = await tx.loginEvent.count({
      where: { role: 'ADMIN', outcome: 'FAILED', stage: { in: ['PASSWORD','MFA'] }, createdAt: { gte: since, lt: now } },
    });
    const total = await tx.session.count({ where });
    const names = can(user, 'users.read');
    const rows = await tx.session.findMany({
      where, skip: (q.page - 1) * q.limit, take: q.limit,
      orderBy: [{ createdAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      select: { id: true, userId: true, originIp: true, userAgent: true, createdAt: true,
        lastSeenAt: true, expiresAt: true, revokedAt: true, mfaVerifiedAt: true,
        user: { select: { active: true, adminIdentity: names ? { select: { firstName: true, lastName: true } } : false } } },
    });
    return {
      summary: { asOf: now, since, mfaVerifiedAt, activeSessions, verifiedActiveSessions, failedLogins24h },
      total, page: q.page, limit: q.limit,
      items: rows.map(({ user: owner, ...row }) => ({
        ...row, current: row.id === identity.sessionId, status: sessionStatus(row, now),
        accountActive: owner.active,
        currentAdminName: names && owner.adminIdentity
          ? [owner.adminIdentity.firstName, owner.adminIdentity.lastName].filter(Boolean).join(' ') || null : null,
      })),
    };
  });
}
