export type Environment = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  redisUrl: string;
  corsOrigins: string[];
  swaggerEnabled: boolean;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  googleRoutesApiKey?: string;
  pickupTargetMinutes?: number;
  deliveryTargetMinutes?: number;
  paymentWebhookSecret?: string;
  paymentProvider: 'mock' | 'disabled' | 'cinetpay' | 'flexpaie';
  trustProxyHops: number;
};

export function validateEnvironment(env: NodeJS.ProcessEnv): Environment {
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) throw new Error('Invalid NODE_ENV');
  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  function requiredUrl(key: string, protocols: string[]): string {
    const raw = env[key];
    if (!raw) throw new Error(`Missing ${key}`);
    try {
      const url = new URL(raw);
      if (!protocols.includes(url.protocol) || !url.hostname) throw new Error();
    } catch { throw new Error(`Invalid ${key}`); }
    return raw;
  }
  const databaseUrl = requiredUrl('DATABASE_URL', ['postgresql:', 'postgres:']);
  const redisUrl = requiredUrl('REDIS_URL', ['redis:', 'rediss:']);
  const corsOrigins = (env.CORS_ORIGINS ?? '').split(',').map(x => x.trim()).filter(Boolean);
  for (const origin of corsOrigins) {
    try { const u = new URL(origin); if (!['http:', 'https:'].includes(u.protocol) || u.origin !== origin || (nodeEnv === 'production' && u.protocol !== 'https:')) throw new Error(); }
    catch { throw new Error('Invalid CORS_ORIGINS'); }
  }
  const swagger = env.SWAGGER_ENABLED ?? (nodeEnv === 'production' ? 'false' : 'true');
  if (!['true','false'].includes(swagger)) throw new Error('Invalid SWAGGER_ENABLED');
  const logLevel = env.LOG_LEVEL ?? 'info';
  if (!['fatal','error','warn','info','debug','trace','silent'].includes(logLevel)) throw new Error('Invalid LOG_LEVEL');
  const paymentProvider = env.PAYMENT_PROVIDER ?? (nodeEnv === 'production' ? 'disabled' : 'mock');
  if (!['mock','disabled','cinetpay','flexpaie'].includes(paymentProvider)) throw new Error('Invalid PAYMENT_PROVIDER');
  if (nodeEnv === 'production' && paymentProvider === 'mock') throw new Error('Mock payments prohibited in production');
  if (['cinetpay','flexpaie'].includes(paymentProvider)) throw new Error('Real payment adapters not implemented: provider validation and escrow activation required');
  const googleRoutesApiKey=env.GOOGLE_ROUTES_API_KEY?.trim()||undefined;
  if(googleRoutesApiKey&&!/^[A-Za-z0-9_-]{20,200}$/.test(googleRoutesApiKey))throw new Error('Invalid GOOGLE_ROUTES_API_KEY');
  function optionalMinutes(key: string): number | undefined {
    const raw = env[key]?.trim();
    if (!raw) return undefined;
    if (!/^[1-9][0-9]{0,3}$/.test(raw) || Number(raw) > 1440) throw new Error('Invalid '+key);
    return Number(raw);
  }
  const pickupTargetMinutes=optionalMinutes('MISSION_PICKUP_TARGET_MINUTES');
  const deliveryTargetMinutes=optionalMinutes('MISSION_DELIVERY_TARGET_MINUTES');
  const paymentWebhookSecret=env.PAYMENT_WEBHOOK_SECRET?.trim()||undefined;
  if(paymentWebhookSecret&&paymentWebhookSecret.length<32)throw new Error('PAYMENT_WEBHOOK_SECRET too short');
  const trustProxyRaw=env.TRUST_PROXY_HOPS?.trim()??'';
  if(trustProxyRaw&&!/^[0-5]$/.test(trustProxyRaw))throw new Error('Invalid TRUST_PROXY_HOPS');
  const trustProxyHops=trustProxyRaw?Number(trustProxyRaw):0;
  return { paymentWebhookSecret,googleRoutesApiKey,pickupTargetMinutes,deliveryTargetMinutes,trustProxyHops,nodeEnv: nodeEnv as Environment['nodeEnv'], port, databaseUrl, redisUrl, corsOrigins, swaggerEnabled: swagger === 'true', logLevel: logLevel as Environment['logLevel'], paymentProvider: paymentProvider as Environment['paymentProvider'] };
}
