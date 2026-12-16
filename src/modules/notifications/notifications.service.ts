import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

const messages: Record<string, [string, string]> = {
  PAYMENT_CONFIRMED: ['checkout', 'Votre paiement est confirmé.'],
  ORDER_RECEIVED: ['order', 'Vous avez une nouvelle commande à préparer.'],
  ORDER_READY: ['order', 'Votre commande est prête pour la collecte.'],
  MISSION_ASSIGNED: ['mission', 'Une nouvelle mission vous a été attribuée.'],
  DELIVERY_STARTED: ['order', 'Votre commande est en route.'],
  ORDER_DELIVERED: ['order', 'Votre commande a été livrée.'],
  SUPPORT_REPLY: ['ticket', 'L’assistance a répondu à votre demande.'],
  SUPPORT_RESOLVED: ['ticket', 'L’assistance a marqué votre demande comme résolue.'],
};

@Injectable()
export class NotificationsService {
  constructor(private readonly db: PrismaService) {}

  async count(recipientId: string) {
    return { unread: await this.db.notification.count({ where: { recipientId, readAt: null } }) };
  }

  list(recipientId: string, q: { limit: number; before?: string; filter?: string }) {
    return this.db.$transaction(async tx => {
      const where: Prisma.NotificationWhereInput = { recipientId };
      if (q.filter === 'unread') where.readAt = null;
      if (q.before) {
        // The cursor may have been marked read since the previous page.
        const cursor = await tx.notification.findFirst({
          where: { recipientId, id: q.before }, select: { createdAt: true, id: true },
        });
        if (!cursor) throw new NotFoundException();
        where.OR = [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ];
      }
      const rows = await tx.notification.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1,
        select: { id: true, kind: true, resourceId: true, createdAt: true, readAt: true },
      });
      const items = rows.slice(0, q.limit).map(row => {
        const [resourceType, message] = messages[row.kind];
        return { ...row, resourceType, message };
      });
      return { items, nextCursor: rows.length > q.limit ? items[items.length - 1].id : null };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  read(recipientId: string, id: string) {
    return this.db.$transaction(async tx => {
      await tx.notification.updateMany({
        where: { recipientId, id, readAt: null }, data: { readAt: new Date() },
      });
      const item = await tx.notification.findFirst({
        where: { recipientId, id }, select: { id: true, readAt: true },
      });
      if (!item) throw new NotFoundException();
      return item;
    });
  }

  async readAll(recipientId: string) {
    const result = await this.db.notification.updateMany({
      where: { recipientId, readAt: null }, data: { readAt: new Date() },
    });
    return { updated: result.count };
  }
}
