import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}
  async isReady(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.all([this.prisma.$queryRaw`SELECT PostGIS_Version()`, this.redis.client.ping()]).then(([, pong]) => pong === 'PONG').catch(() => false),
        new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 2500); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
  }
}
