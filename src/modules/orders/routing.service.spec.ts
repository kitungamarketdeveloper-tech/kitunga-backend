import { RoutingService } from './routing.service';
import type { GoogleRoutesService } from './google-routes.service';
import type { AuthRateLimit } from '../auth/rate-limit.service';

describe('Individual Google routing adapter', () => {
  const from = { latitude: -4.3, longitude: 15.3 };
  const to = { latitude: -4.4, longitude: 15.4 };
  function fixture() {
    const result = { provider: 'GOOGLE_ROUTES', travelMode: 'DRIVE', roadDistanceMeters: 2000,
      durationSeconds: 400, calculatedAt: new Date().toISOString(), encodedPolyline: 'private-polyline' };
    const google = { enabled: true, compute: jest.fn().mockResolvedValue(result) };
    const rate = { check: jest.fn().mockResolvedValue(undefined) };
    return { result, google, rate, service: new RoutingService(google as unknown as GoogleRoutesService, rate as unknown as AuthRateLimit) };
  }

  it('shares the admin quota, and returns only road estimates', async () => {
    const { service, google, rate, result } = fixture();
    const response = await service.route('buyer', from, to);
    expect(response).toEqual({ provider: 'GOOGLE_ROUTES', travelMode: 'DRIVE', roadDistanceMeters: 2000,
      durationSeconds: 400, calculatedAt: result.calculatedAt });
    expect(response).not.toHaveProperty('encodedPolyline');
    expect(rate.check.mock.calls).toEqual([
      ['google-route-user','buyer',6,60],
      ['google-route-project-minute','kitunga',30,60],
      ['google-route-project-day','kitunga',1000,86400],
    ]);
    expect(google.compute).toHaveBeenCalledWith(from,to);
  });

  it('does not spend quota when disabled or coordinates are invalid', async () => {
    const { service, google, rate } = fixture();
    google.enabled = false;
    expect(await service.route('buyer',from,to)).toBeNull();
    google.enabled = true;
    expect(await service.route('buyer',{latitude:91,longitude:15},to)).toBeNull();
    expect(rate.check).not.toHaveBeenCalled();
    expect(google.compute).not.toHaveBeenCalled();
  });

  it('keeps GPS usable when quota or provider is unavailable', async () => {
    const { service, google, rate } = fixture();
    rate.check.mockRejectedValueOnce(new Error('quota unavailable'));
    expect(await service.route('buyer',from,to)).toBeNull();
    expect(google.compute).not.toHaveBeenCalled();
    google.compute.mockResolvedValueOnce(null);
    expect(await service.route('buyer',from,to)).toBeNull();
  });
});
