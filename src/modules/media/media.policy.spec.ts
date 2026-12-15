import { allowedRole, validFile, MAX_BYTES } from './media.policy';
import { storageConfig } from './storage.config';
describe('Media policy',()=>{
 const png=Buffer.from([137,80,78,71,13,10,26,10]);const pdf=Buffer.from('%PDF-1.7');
 it('accepts matching PNG',()=>expect(validFile('PROFILE',png,'image/png')).toBe(true));
 it('rejects spoofed MIME',()=>expect(validFile('PROFILE',png,'image/jpeg')).toBe(false));
 it('rejects PDF outside KYC',()=>expect(validFile('PRODUCT',pdf,'application/pdf')).toBe(false));
 it('accepts KYC PDF signature',()=>expect(validFile('KYC',pdf,'application/pdf')).toBe(true));
 it('rejects large file',()=>expect(validFile('KYC',Buffer.alloc(MAX_BYTES+1),'application/pdf')).toBe(false));
 it('permits customer KYC at role level; declaration is checked in MediaService',()=>expect(allowedRole('CUSTOMER','KYC')).toBe(true));
 it('allows farmer product',()=>expect(allowedRole('FARMER','PRODUCT')).toBe(true));
 it('denies rider product',()=>expect(allowedRole('RIDER','PRODUCT')).toBe(false));
 it('disables storage by default',()=>expect(storageConfig({})).toBeNull());
 it('requires configured endpoint',()=>expect(()=>storageConfig({STORAGE_PROVIDER:'s3'})).toThrow('S3_ENDPOINT'));
});
