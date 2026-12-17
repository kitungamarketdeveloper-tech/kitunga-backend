import type { Environment } from '../../config/environment';
import { GoogleRoutesService, parseGoogleRoute } from './google-routes.service';

const key = 'test-key-not-a-real-google-secret';
const payload = { routes: [{ distanceMeters: 1200, duration: '93.2s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' } }] };
describe('Google Routes integration', () => {
  afterEach(() => jest.restoreAllMocks());

  it('validates distance, duration and encoded polyline', () => {
    expect(parseGoogleRoute(payload)).toEqual({ roadDistanceMeters: 1200, durationSeconds: 94, encodedPolyline: payload.routes[0].polyline.encodedPolyline });
    for (const invalid of [
      { routes: [] }, { routes: [payload.routes[0], payload.routes[0]] },
      { routes: [{ ...payload.routes[0], distanceMeters: -1 }] },
      { routes: [{ ...payload.routes[0], duration: 'Infinitys' }] },
      { routes: [{ ...payload.routes[0], polyline: { encodedPolyline: '<script>' } }] },
    ]) expect(parseGoogleRoute(invalid)).toBeNull();
  });

  it('uses the fixed endpoint, server key and minimal field mask', async () => {
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(payload)));
    const service = new GoogleRoutesService({ googleRoutesApiKey: key } as Environment);
    const result = await service.compute({ latitude: -4.3, longitude: 15.3 }, { latitude: -4.4, longitude: 15.4 });
    expect(result).toMatchObject({ provider: 'GOOGLE_ROUTES', travelMode: 'DRIVE', durationSeconds: 94 });
    expect(result).not.toHaveProperty('apiKey');
    expect(request).toHaveBeenCalledWith('https://routes.googleapis.com/directions/v2:computeRoutes', expect.objectContaining({
      method: 'POST', redirect: 'error', headers: {
        'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
      },
    }));
    const body = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(body.origin.location.latLng).toEqual({ latitude: -4.3, longitude: 15.3 });
    expect(body.travelMode).toBe('DRIVE');
  });

  it('returns no route when disabled, coordinates invalid or provider fails', async () => {
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429 }));
    const point = { latitude: -4.3, longitude: 15.3 };
    expect(await new GoogleRoutesService({} as Environment).compute(point, point)).toBeNull();
    const service = new GoogleRoutesService({ googleRoutesApiKey: key } as Environment);
    expect(await service.compute({ latitude: 100, longitude: 15 }, point)).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(await service.compute(point, point)).toBeNull();
    request.mockResolvedValueOnce(new Response('x'.repeat(256 * 1024 + 1)));
    expect(await service.compute(point, point)).toBeNull();
  });
});
