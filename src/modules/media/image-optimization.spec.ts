import sharp from 'sharp';
import { optimizeImage } from './image-optimization';
describe('WebP optimization',()=>{
 it('converts PNG logo to WebP preserving alpha and proportions',async()=>{
  const input=await sharp({create:{width:100,height:50,channels:4,background:{r:30,g:70,b:150,alpha:0.5}}}).png().toBuffer();
  const out=await optimizeImage('OPERATOR_LOGO',input,'image/png'),m=await sharp(out.buffer).metadata();
  expect(out.mime).toBe('image/webp');expect(m.width).toBe(100);expect(m.height).toBe(50);expect(m.hasAlpha).toBe(true);
 });
 it('limits product resolution without stretching',async()=>{const input=await sharp({create:{width:2000,height:1000,channels:3,background:'red'}}).png().toBuffer();const out=await optimizeImage('PRODUCT',input,'image/png');const m=await sharp(out.buffer).metadata();expect(m.width).toBe(1600);expect(m.height).toBe(800);});
 it('keeps evidence bytes and rejects malformed public images',async()=>{const b=Buffer.from('evidence');expect((await optimizeImage('KYC',b,'application/pdf')).buffer).toBe(b);await expect(optimizeImage('PRODUCT',b,'image/png')).rejects.toThrow();});
});
