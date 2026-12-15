import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV } from '../config/config.module';
import type { Environment } from '../config/environment';
@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;
  constructor(@Inject(ENV) env: Environment) {
    this.client = new Redis(env.redisUrl, { lazyConnect: true, connectTimeout: 2000, commandTimeout: 2000, maxRetriesPerRequest: 1, enableOfflineQueue: false });
    this.client.on('error', () => { /* readiness reports dependency failure without exposing credentials */ });
    void this.client.connect().catch(() => undefined);
  }
  onModuleDestroy() { this.client.disconnect(); }
}
