import { digest, equalDigest, newOtp, newSecret } from './auth.crypto';
import { authConfig } from './auth.config';
describe('Auth primitives',()=>{
  it('creates 4-digit OTPs',()=>{for(let i=0;i<100;i++)expect(newOtp()).toMatch(/^\d{4}$/);});
  it('creates 256-bit random tokens',()=>{expect(Buffer.from(newSecret(),'base64url')).toHaveLength(32);expect(newSecret()).not.toBe(newSecret());});
  it('separates credential scopes',()=>{expect(equalDigest(digest('key','otp','1234'),digest('key','pin','1234'))).toBe(false);});
  it('validates matching digests',()=>{const hash=digest('key','otp','1234');expect(equalDigest(hash,hash)).toBe(true);expect(equalDigest(hash,'')).toBe(false);});
  it('rejects mock SMS in production',()=>expect(()=>authConfig({NODE_ENV:'production',AUTH_JWT_SECRET:'a'.repeat(32),AUTH_PEPPER:'b'.repeat(32),SMS_PROVIDER:'mock'})).toThrow());
});
