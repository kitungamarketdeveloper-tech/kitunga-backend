export const categories = ['ACCOUNT', 'ORDER', 'PAYMENT', 'DELIVERY', 'OTHER'];
export const statuses = ['OPEN', 'WAITING_USER', 'RESOLVED', 'CLOSED'];
export const actions = ['REPLY', 'RESOLVE', 'REOPEN', 'CLOSE'];

export function nextStatus(status: string, action: string, staff: boolean) {
  if (status === 'RESOLVED' && !staff) {
    if (action === 'REOPEN') return 'OPEN';
    if (action === 'CLOSE') return 'CLOSED';
  }
  if (status !== 'OPEN' && status !== 'WAITING_USER') return null;
  if (action === 'REPLY') return staff ? 'WAITING_USER' : 'OPEN';
  if (staff && action === 'RESOLVE') return 'RESOLVED';
  if (!staff && action === 'CLOSE') return 'CLOSED';
  return null;
}
