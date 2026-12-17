import { OnGatewayConnection, OnGatewayDisconnect, WebSocketGateway } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { IncomingMessage } from 'node:http';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { TrackingService, type TrackingScope } from './tracking.service';
import { FleetTrackingService } from './fleet-tracking.service';

const INTERVAL_MS = 10_000;
const MAX_CONNECTIONS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Target =
  | { kind: 'mission'; id: string; scope: TrackingScope }
  | { kind: 'fleet' };

type Subscription = {
  target: Target;
  timer: ReturnType<typeof setInterval>;
  busy: boolean;
};

function missionId(payload: unknown): string {
  if (!payload || typeof payload !== 'object' || !('id' in payload) ||
      typeof payload.id !== 'string' || !UUID.test(payload.id)) {
    throw new Error('INPUT');
  }
  return payload.id;
}

function trackingScope(role: string): TrackingScope {
  if (role === 'CUSTOMER' || role === 'RIDER' || role === 'ADMIN') return role;
  throw new Error('ROLE');
}

@WebSocketGateway({
  namespace: '/tracking',
  transports: ['websocket'],
  maxHttpBufferSize: 4096,
  allowRequest: (request: IncomingMessage, callback: (err: string | null, success: boolean) => void) => {
    const origin = request.headers.origin;
    const allowed = (process.env.CORS_ORIGINS ?? '').split(',').map(value => value.trim());
    callback(null, !origin || allowed.includes(origin));
  },
})
export class TrackingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly sockets = new Set<string>();
  private readonly requests = new Map<string, symbol>();

  constructor(
    private readonly jwt: JwtService,
    private readonly svc: TrackingService,
    private readonly rate: AuthRateLimit,
    private readonly fleet: FleetTrackingService,
  ) {}

  private async principal(socket: Socket) {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || token.length > 4096) throw new Error('AUTH');
    const claims = await this.jwt.verifyAsync<{ sub: string; sid: string }>(token);
    if (typeof claims.sub !== 'string' || typeof claims.sid !== 'string') throw new Error('AUTH');
    return this.svc.identity(claims.sub, claims.sid);
  }

  async handleConnection(socket: Socket) {
    if (this.sockets.size >= MAX_CONNECTIONS) {
      socket.disconnect(true);
      return;
    }
    this.sockets.add(socket.id);
    try {
      const actor = await this.principal(socket);
      await this.rate.check('tracking-socket-connect', actor.userId, 12, 60);
      trackingScope(actor.role);
      if (!socket.connected || !this.sockets.has(socket.id)) return;
      socket.on('subscribe', (payload: unknown) => this.subscribe(socket, 'mission', payload));
      socket.on('subscribe:fleet', () => this.subscribe(socket, 'fleet'));
      socket.on('unsubscribe', () => this.cancel(socket.id));
      socket.emit('tracking:ready', { intervalMs: INTERVAL_MS });
    } catch {
      this.handleDisconnect(socket);
      socket.disconnect(true);
    }
  }

  private async subscribe(socket: Socket, kind: Target['kind'], payload?: unknown) {
    if (!socket.connected || !this.sockets.has(socket.id)) return;
    this.cancel(socket.id);
    const request = Symbol();
    this.requests.set(socket.id, request);
    const isCurrent = () => socket.connected && this.requests.get(socket.id) === request;
    try {
      const id = kind === 'mission' ? missionId(payload) : undefined;
      const actor = await this.principal(socket);
      await this.rate.check('tracking-subscribe', actor.userId, 12, 60);
      if (!isCurrent()) return;
      const scope = trackingScope(actor.role);
      let target: Target;
      if (kind === 'fleet') {
        if (scope !== 'ADMIN') throw new Error('ROLE');
        target = { kind: 'fleet' };
      } else {
        if (!id) throw new Error('INPUT');
        target = { kind: 'mission', id, scope };
      }
      const subscription: Subscription = {
        target,
        busy: false,
        timer: setInterval(() => void this.tick(socket), INTERVAL_MS),
      };
      this.subscriptions.set(socket.id, subscription);
      await this.tick(socket, true);
    } catch {
      if (isCurrent()) this.fail(socket);
    }
  }

  private async tick(socket: Socket, audit = false) {
    const subscription = this.subscriptions.get(socket.id);
    if (!subscription || subscription.busy || !socket.connected) return;
    subscription.busy = true;
    try {
      const actor = await this.principal(socket);
      const { target } = subscription;
      const payload = target.kind === 'fleet'
        ? await this.fleet.stream(actor, audit)
        : await this.svc.snapshot(actor, target.id, target.scope, false, audit);
      if (socket.connected && this.subscriptions.get(socket.id) === subscription) {
        socket.emit(target.kind === 'fleet' ? 'tracking:fleet' : 'tracking:update', payload);
      }
    } catch {
      if (this.subscriptions.get(socket.id) === subscription) this.fail(socket);
    } finally {
      subscription.busy = false;
    }
  }

  private fail(socket: Socket) {
    socket.emit('tracking:error', { code: 'UNAVAILABLE' });
    this.handleDisconnect(socket);
    socket.disconnect(true);
  }

  private cancel(id: string) {
    const subscription = this.subscriptions.get(id);
    if (subscription) clearInterval(subscription.timer);
    this.subscriptions.delete(id);
    this.requests.delete(id);
  }

  handleDisconnect(socket: Socket) {
    this.cancel(socket.id);
    this.sockets.delete(socket.id);
  }
}
