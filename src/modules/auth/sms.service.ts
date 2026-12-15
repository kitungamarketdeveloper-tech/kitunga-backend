import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AUTH_CONFIG, type AuthConfig } from './auth.config';
export abstract class SmsSender { abstract sendOtp(phone: string, otp: string): Promise<void>; }
@Injectable()
export class ConfiguredSmsSender extends SmsSender {
  constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig) { super(); }
  async sendOtp(_phone: string, _otp: string): Promise<void> {
    // Mock intentionally discards the OTP. Tests inject a capturing sender.
    // No OTP is returned by HTTP or written to logs.
    if (this.config.sms !== 'mock') throw new ServiceUnavailableException('SMS non configuré');
  }
}
