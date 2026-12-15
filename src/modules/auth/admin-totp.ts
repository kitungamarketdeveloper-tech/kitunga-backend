import { createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual } from 'node:crypto';
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes:Buffer){let bits=0,value=0,out='';for(const b of bytes){value=(value<<8)|b;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(value>>>bits)&31];}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out;}
export function totpAt(secret:Buffer,step:bigint,digits=6){const counter=Buffer.alloc(8);counter.writeBigUInt64BE(step);const h=createHmac('sha1',secret).update(counter).digest();return ((h.readUInt32BE(h[h.length-1]&15)&0x7fffffff)%10**digits).toString().padStart(digits,'0');}
export function acceptedTotpStep(secret:Buffer,code:string,now:Date,last:bigint|null):bigint|null{
 if(!/^\d{6}$/.test(code))return null;
 const current=BigInt(Math.floor(now.getTime()/30000));
 for(const step of [current,current-1n,current+1n]){
  if(step<0n||(last!==null&&step<=last))continue;
  if(timingSafeEqual(Buffer.from(totpAt(secret,step)),Buffer.from(code)))return step;
 }
 return null;
}
const key=(pepper:string)=>createHmac('sha256',pepper).update('kitunga:admin:totp:aes:v1').digest();
export function encryptTotp(secret:Buffer,pepper:string,userId:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(pepper),iv);cipher.setAAD(Buffer.from(userId));const data=Buffer.concat([cipher.update(secret),cipher.final()]);return [iv,cipher.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');}
export function decryptTotp(value:string,pepper:string,userId:string){const [iv,tag,data]=value.split('.').map(x=>Buffer.from(x,'base64url'));const cipher=createDecipheriv('aes-256-gcm',key(pepper),iv);cipher.setAAD(Buffer.from(userId));cipher.setAuthTag(tag);return Buffer.concat([cipher.update(data),cipher.final()]);}
export function newTotpSecret(){return randomBytes(20);}
