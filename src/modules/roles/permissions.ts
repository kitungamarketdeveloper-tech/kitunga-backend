export const ROLES = ['CUSTOMER','FARMER','RIDER','ADMIN'] as const;
export type Role = typeof ROLES[number];
export const PERMISSIONS = ['users.read','users.manage','sessions.revoke','sessions.read','security.read','audit.read','customers.read','farmers.read','riders.read','riders.provision','riders.manage','riders.location.read','kyc.read','kyc.review','catalog.read','catalog.manage','inventory.read','pricing.read','pricing.approve','payouts.destination.review','payment.operators.manage','orders.read','delivery.manage','delivery.read','orders.preparation.manage','missions.read','missions.assign','missions.incidents.manage','ledger.read','wallets.read','commissions.read','commissions.manage','payments.read','payments.refresh','escrow.read','escrow.recover','disbursements.read','disbursements.manage','disbursements.dispatch','withdrawal.rules.manage','reconciliation.read','reconciliation.import','reconciliation.review','rider.pay.read','rider.pay.manage','rider.pay.settle','disputes.read','disputes.manage','disputes.approve','reviews.read','reviews.manage','support.read','support.manage','alerts.read','alerts.acknowledge','registers.export'] as const;
export type Permission = typeof PERMISSIONS[number];
export interface Principal { role:string; active:boolean; superAdmin:boolean; permissions:{permission:string}[] }
export function can(principal:Principal, permission:Permission):boolean {
  return principal.active && principal.role==='ADMIN' && (principal.superAdmin || principal.permissions.some(p=>p.permission===permission));
}
