import { Inject, Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';
import { ENV } from '../config/config.module';
import type { Environment } from '../config/environment';
@Injectable()
export class AppLogger implements LoggerService {
  private readonly logger;
  constructor(@Inject(ENV) env: Environment) { this.logger = pino({ level: env.logLevel, redact: ['password','token','authorization','otp','pin'] }); }
  log(message: unknown, ...args: unknown[]) { this.logger.info({ context: args.at(-1) }, String(message)); }
  error(message: unknown, ...args: unknown[]) { this.logger.error({ context: args.at(-1) }, String(message)); }
  warn(message: unknown, ...args: unknown[]) { this.logger.warn({ context: args.at(-1) }, String(message)); }
  debug(message: unknown, ...args: unknown[]) { this.logger.debug({ context: args.at(-1) }, String(message)); }
  verbose(message: unknown, ...args: unknown[]) { this.logger.trace({ context: args.at(-1) }, String(message)); }
}
