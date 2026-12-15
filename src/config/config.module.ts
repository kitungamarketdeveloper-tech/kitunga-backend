import { Global, Module } from '@nestjs/common';
import { validateEnvironment } from './environment';
export const ENV = Symbol('ENV');
@Global()
@Module({ providers: [{ provide: ENV, useFactory: () => validateEnvironment(process.env) }], exports: [ENV] })
export class ConfigModule {}
