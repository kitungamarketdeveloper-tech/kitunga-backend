import { Injectable } from '@nestjs/common';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { GoogleRoutesService } from './google-routes.service';
import { checkGoogleRouteBudget } from './google-route-budget';
import { validPoint, type GeoPoint } from './tracking.policy';

@Injectable()
export class RoutingService {
  constructor(private readonly google: GoogleRoutesService, private readonly rate: AuthRateLimit) {}

  /** Individual tracking exposes only the estimate, never an exact polyline to Market.
   * Quota exhaustion must not interrupt ordinary GPS tracking.
   */
  async route(userId: string, from: GeoPoint, to: GeoPoint) {
    if (!this.google.enabled || !validPoint(from) || !validPoint(to)) return null;
    try {
      await checkGoogleRouteBudget(this.rate, userId);
    } catch {
      return null;
    }
    const route = await this.google.compute(from, to);
    if (!route) return null;
    return {
      provider: route.provider,
      travelMode: route.travelMode,
      roadDistanceMeters: route.roadDistanceMeters,
      durationSeconds: route.durationSeconds,
      calculatedAt: route.calculatedAt,
    };
  }
}
