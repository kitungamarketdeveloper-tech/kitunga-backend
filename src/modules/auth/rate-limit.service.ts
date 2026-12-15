import { Injectable, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from '../../database/redis.service';
@Injectable()
export class AuthRateLimit {
  constructor(private readonly redis: RedisService) {}
  async check(scope: string, identity: string, max: number, seconds: number) {
    const key = 'kitunga:auth:limit:' + createHash('sha256').update(JSON.stringify([scope,identity])).digest('hex');
    let count: number;
    try { count = Number(await this.redis.client.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n",1,key,seconds)); }
    catch { throw new ServiceUnavailableException('Contrôle de sécurité indisponible'); }
    if (count > max) throw new HttpException('Trop de tentatives',429);
  }
}
