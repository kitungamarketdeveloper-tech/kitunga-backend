import { BadRequestException } from '@nestjs/common';
import type { Permission } from '../roles/permissions';
import { reportingWindow } from '../dashboard/dashboard.policy';

export const rights = {
  ORDER: 'orders.read', MISSION: 'missions.read', PAYMENT: 'payments.read',
  WITHDRAWAL: 'disbursements.read', REFUND: 'disbursements.read', RIDER_SETTLEMENT: 'rider.pay.read',
} as const satisfies Record<string, Permission>;
export type Source = keyof typeof rights;
export const sources = Object.keys(rights) as Source[];
export type Preferences = { days: number; pageSize: number; currency: string };
export type Filters = {
  from?: string; to?: string; currency?: string; source?: Source; status?: string;
  page?: number; limit?: number; reference?: string;
};
export type Entry = {
  id: string; source: Source; reference: string; occurredAt: Date;
  status: string; currency: string | null; amount: string | null;
};

export function period(q: Filters, days: number, now = new Date()) {
  const day = 86400000;
  const midnight = (date: string) => {
    const value = new Date(date + 'T00:00:00+01:00');
    if (!Number.isFinite(+value) || new Date(+value + 3600000).toISOString().slice(0, 10) !== date)
      throw new BadRequestException('Date invalide');
    return +value;
  };
  const end = (q.to ? midnight(q.to) : +reportingWindow(now, 1).today) + day;
  const start = q.from ? midnight(q.from) : end - days * day;
  if (start >= end || end - start > 366 * day) throw new BadRequestException('Période invalide (1 à 366 jours)');
  return { start: new Date(start), endExclusive: new Date(end) };
}

export function csv(rows: Entry[]) {
  const quote = (value: string | null) => {
    const raw = (value ?? '').replace(/[\r\n\t]/g, ' ');
    const safe = /^\s*[=+@\-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return '\uFEFFType;Identifiant;Référence;Date UTC;Statut;Devise;Montant\r\n' +
    rows.map(r => [r.source, r.id, r.reference, r.occurredAt.toISOString(), r.status, r.currency, r.amount]
      .map(quote).join(';')).join('\r\n');
}
