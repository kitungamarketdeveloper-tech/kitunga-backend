import type { AuthRateLimit } from '../auth/rate-limit.service';

/** Shared quota across individual tracking and explicit administrator routes.
 * Redis stores only rate counters, not Google route responses.
 */
export async function checkGoogleRouteBudget(rate: AuthRateLimit, userId: string) {
  await rate.check('google-route-user', userId, 6, 60);
  await rate.check('google-route-project-minute', 'kitunga', 30, 60);
  await rate.check('google-route-project-day', 'kitunga', 1000, 86_400);
}
