import { validateEnvironment } from './environment';
const base = { DATABASE_URL: 'postgresql://localhost/kitunga', REDIS_URL: 'redis://localhost:6379' };
describe('Environment', () => {
  it('defaults to development', () => expect(validateEnvironment(base).port).toBe(3000));
  it('rejects missing database URL', () => expect(() => validateEnvironment({})).toThrow('DATABASE_URL'));
  it('rejects invalid port', () => expect(() => validateEnvironment({...base, PORT:'0'})).toThrow('PORT'));
  it('rejects mock in production', () => expect(() => validateEnvironment({...base, NODE_ENV:'production', PAYMENT_PROVIDER:'mock'})).toThrow('Mock'));
  it('disables payment and docs by default in production', () => expect(validateEnvironment({...base, NODE_ENV:'production'})).toMatchObject({paymentProvider:'disabled',swaggerEnabled:false}));
  it('rejects wildcard origins', () => expect(() => validateEnvironment({...base, CORS_ORIGINS:'*'})).toThrow('CORS'));
  it('rejects short payment webhook secrets', () => expect(() => validateEnvironment({...base,PAYMENT_WEBHOOK_SECRET:'short'})).toThrow('PAYMENT_WEBHOOK_SECRET'));
  it('rejects unimplemented payment providers', () => expect(() => validateEnvironment({...base,PAYMENT_PROVIDER:'cinetpay'})).toThrow('not implemented'));
});
