export const AUTH_CONFIG = Symbol('AUTH_CONFIG');
export function authConfig(env: NodeJS.ProcessEnv) {
  const jwtSecret = env.AUTH_JWT_SECRET;
  const pepper = env.AUTH_PEPPER;
  const sms = env.SMS_PROVIDER ?? 'disabled';
  if (!jwtSecret || !pepper || Buffer.byteLength(jwtSecret) < 32 || Buffer.byteLength(pepper) < 32 || jwtSecret === pepper) throw new Error('AUTH_JWT_SECRET and AUTH_PEPPER must be distinct secrets of at least 32 bytes');
  if (!['disabled','mock','twilio'].includes(sms) || (env.NODE_ENV === 'production' && sms === 'mock')) throw new Error('Invalid SMS_PROVIDER');
  return { jwtSecret, pepper, sms };
}
export type AuthConfig = ReturnType<typeof authConfig>;
