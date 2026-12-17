import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Environment } from '../../config/environment';
import { validPoint, type GeoPoint } from './tracking.policy';

const ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const FIELD_MASK = 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline';
const MAX_RESPONSE_BYTES = 256 * 1024;

export type GoogleRoute = {
  provider: 'GOOGLE_ROUTES';
  travelMode: 'DRIVE';
  roadDistanceMeters: number;
  durationSeconds: number;
  encodedPolyline: string;
  calculatedAt: string;
};

export function parseGoogleRoute(value: unknown): Omit<GoogleRoute, 'provider' | 'travelMode' | 'calculatedAt'> | null {
  if (!value || typeof value !== 'object') return null;
  const routes = (value as { routes?: unknown }).routes;
  if (!Array.isArray(routes) || routes.length !== 1) return null;
  const route: unknown = routes[0];
  if (!route || typeof route !== 'object') return null;
  const { distanceMeters, duration, polyline } = route as {
    distanceMeters?: unknown; duration?: unknown; polyline?: { encodedPolyline?: unknown };
  };
  const encodedPolyline = polyline?.encodedPolyline;
  if (typeof distanceMeters !== 'number' || !Number.isSafeInteger(distanceMeters) ||
      distanceMeters < 0 || distanceMeters > 20_000_000 ||
      typeof duration !== 'string' || !/^\d{1,7}(?:\.\d{1,9})?s$/.test(duration) ||
      typeof encodedPolyline !== 'string' || !/^[\x3f-\x7e]{1,100000}$/.test(encodedPolyline)) return null;
  const durationSeconds = Math.ceil(Number(duration.slice(0, -1)));
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds > 604_800) return null;
  return { roadDistanceMeters: distanceMeters, durationSeconds, encodedPolyline };
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.body) return null;
  if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_RESPONSE_BYTES) {
    await response.body.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } finally {
    reader.releaseLock();
  }
}

@Injectable()
export class GoogleRoutesService {
  constructor(@Inject(ENV) private readonly environment: Environment) {}

  get enabled(): boolean {
    return !!this.environment.googleRoutesApiKey;
  }

  /** One explicit calculation; no storage of Google route content. */
  async compute(from: GeoPoint, to: GeoPoint): Promise<GoogleRoute | null> {
    const key = this.environment.googleRoutesApiKey;
    if (!key || !validPoint(from) || !validPoint(to)) return null;
    const waypoint = (point: GeoPoint) => ({
      location: { latLng: { latitude: point.latitude, longitude: point.longitude } },
    });
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': FIELD_MASK,
        },
        body: JSON.stringify({
          origin: waypoint(from),
          destination: waypoint(to),
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_UNAWARE',
          polylineQuality: 'OVERVIEW',
          polylineEncoding: 'ENCODED_POLYLINE',
          computeAlternativeRoutes: false,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      const route = parseGoogleRoute(await boundedJson(response));
      return route ? { provider: 'GOOGLE_ROUTES', travelMode: 'DRIVE', ...route, calculatedAt: new Date().toISOString() } : null;
    } catch {
      // Never log the key, coordinates, or provider response.
      return null;
    }
  }
}
