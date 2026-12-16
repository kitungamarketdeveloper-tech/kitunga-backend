import { publicDetails } from './audit.policy';

it('exposes only known states, never session identifiers or arbitrary nested values', () => {
  expect(publicDetails('USER_STATUS', { before: true, after: false, sessionId: 'private',
    proof: { secret: 'hidden' } })).toEqual({ before: true, after: false });
  expect(publicDetails('SESSION_REVOKED', { sessionId: 'private' })).toEqual({});
  expect(publicDetails('UNKNOWN_EVENT', { reason: 'hidden' })).toEqual({});
  expect(publicDetails('USER_ROLE', { before: { role: 'ADMIN' }, after: 'RIDER' })).toEqual({ after: 'RIDER' });
});

it('keeps the KYC decision and masks common sensitive values in reasons', () => {
  const data = publicDetails('KYC_REVIEW', { decision: 'REJECTED',
    reason: 'Contact +243 812 345 678 ou test@example.com PIN 1234', token: 'hidden' });
  expect(data.decision).toBe('REJECTED');
  expect(data.reason).toBe('Contact [masqué] ou [masqué] [masqué]');
});
