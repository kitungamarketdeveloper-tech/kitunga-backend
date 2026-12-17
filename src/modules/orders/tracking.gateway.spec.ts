import type { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { AuthRateLimit } from '../auth/rate-limit.service';
import type { FleetTrackingService } from './fleet-tracking.service';
import type { TrackingService } from './tracking.service';
import { TrackingGateway } from './tracking.gateway';

type Handler = (...args: unknown[]) => unknown;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

describe('Tracking gateway lifecycle', () => {
  const actor = { userId: 'admin', sessionId: 'session', role: 'ADMIN', phone: '+243812345678' };
  const missionId = '01234567-abcd-4000-8000-123456789abc';
  const frame = { asOf: new Date(), items: [], nextAfter: null };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  async function fixture(role = 'ADMIN') {
    const identity = { ...actor, role };
    const handlers = new Map<string, Handler>();
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: identity.userId, sid: identity.sessionId }) };
    const tracking = {
      identity: jest.fn().mockResolvedValue(identity),
      snapshot: jest.fn().mockResolvedValue({ mission: { id: missionId } }),
    };
    const rate = { check: jest.fn().mockResolvedValue(undefined) };
    const fleet = { stream: jest.fn().mockResolvedValue(frame) };
    const socket = {
      id: 'socket', connected: true, handshake: { auth: { token: 'test-token' } },
      on: jest.fn((event: string, handler: Handler) => handlers.set(event, handler)),
      emit: jest.fn(),
      disconnect: jest.fn(() => { socket.connected = false; }),
    };
    const gateway = new TrackingGateway(
      jwt as unknown as JwtService, tracking as unknown as TrackingService,
      rate as unknown as AuthRateLimit, fleet as unknown as FleetTrackingService,
    );
    await gateway.handleConnection(socket as unknown as Socket);
    const invoke = (name: string, ...args: unknown[]) => {
      const handler = handlers.get(name);
      if (!handler) throw new Error('Missing handler: ' + name);
      return Promise.resolve(handler(...args));
    };
    const close = () => {
      socket.connected = false;
      gateway.handleDisconnect(socket as unknown as Socket);
    };
    return { gateway, socket, tracking, rate, fleet, jwt, invoke, close, identity };
  }

  it('sends immediate and periodic snapshots, auditing only the initial read', async () => {
    const { socket, fleet, invoke, close, identity } = await fixture();
    await invoke('subscribe:fleet');
    expect(fleet.stream).toHaveBeenNthCalledWith(1, identity, true);
    expect(socket.emit).toHaveBeenCalledWith('tracking:fleet', frame);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(fleet.stream).toHaveBeenNthCalledWith(2, identity, false);
    await invoke('unsubscribe');
    await jest.advanceTimersByTimeAsync(20_000);
    expect(fleet.stream).toHaveBeenCalledTimes(2);
    close();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rejects fleet subscriptions from riders', async () => {
    const { socket, fleet, invoke } = await fixture('RIDER');
    await invoke('subscribe:fleet');
    expect(fleet.stream).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('tracking:error', { code: 'UNAVAILABLE' });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not restore an abonnement cancelled during authorization', async () => {
    const { tracking, fleet, identity, invoke, close } = await fixture();
    const pending = deferred<typeof identity>();
    tracking.identity.mockReturnValueOnce(pending.promise);
    const subscribe = invoke('subscribe:fleet');
    await invoke('unsubscribe');
    pending.resolve(identity);
    await subscribe;
    await jest.advanceTimersByTimeAsync(20_000);
    expect(fleet.stream).not.toHaveBeenCalled();
    close();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps the most recent subscription when authorization completes out of order', async () => {
    const { tracking, fleet, identity, invoke, close } = await fixture();
    const pending = deferred<typeof identity>();
    tracking.identity.mockReturnValueOnce(pending.promise);
    const older = invoke('subscribe:fleet');
    await invoke('subscribe', { id: missionId });
    pending.resolve(identity);
    await older;
    expect(fleet.stream).not.toHaveBeenCalled();
    expect(tracking.snapshot).toHaveBeenCalledWith(identity, missionId, 'ADMIN', false, true);
    close();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not emit an old frame after cancellation and avoids overlapping reads', async () => {
    const { socket, fleet, invoke, close } = await fixture();
    const pending = deferred<typeof frame>();
    fleet.stream.mockReturnValueOnce(pending.promise);
    const subscribe = invoke('subscribe:fleet');
    await jest.advanceTimersByTimeAsync(20_000);
    expect(fleet.stream).toHaveBeenCalledTimes(1);
    await invoke('unsubscribe');
    pending.resolve(frame);
    await subscribe;
    expect(socket.emit).not.toHaveBeenCalledWith('tracking:fleet', frame);
    close();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops diffusion and clears timers when a session or permission becomes invalid', async () => {
    const { socket, fleet, invoke } = await fixture();
    await invoke('subscribe:fleet');
    fleet.stream.mockRejectedValueOnce(new Error('revoked'));
    await jest.advanceTimersByTimeAsync(10_000);
    expect(socket.emit).toHaveBeenCalledWith('tracking:error', { code: 'UNAVAILABLE' });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    await jest.advanceTimersByTimeAsync(20_000);
    expect(fleet.stream).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });
});
