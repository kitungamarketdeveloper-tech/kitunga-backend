import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
export const newOtp = () => randomInt(0, 10000).toString().padStart(4, '0');
export const newSecret = () => randomBytes(32).toString('base64url');
export const digest = (key: string, scope: string, value: string) => createHmac('sha256', key).update(JSON.stringify([scope,value])).digest('hex');
export function equalDigest(a: string, b: string) {
  const x = Buffer.from(a, 'hex'), y = Buffer.from(b, 'hex');
  return x.length === 32 && y.length === 32 && timingSafeEqual(x,y);
}
