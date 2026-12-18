import { randomBytes } from 'node:crypto';
import { equalDigest } from './auth.crypto';
export type AdminPurpose='ACTIVATION'|'RECOVERY'|'LOGIN'|'MFA_RESET';
export type AdminState={activatedAt:Date|null;totpEncrypted:string|null;user:{role:string;active:boolean;passwordHash:string|null}};
export const RECOVERY_CODE_COUNT=10;
export const RECOVERY_CODE_PATTERN=/^[A-F0-9]{4}-[A-F0-9]{4}$/;
export function adminEligible(identity:AdminState|null,purpose:AdminPurpose):boolean{
 if(!identity||!identity.user.active||identity.user.role!=='ADMIN')return false;
 const activated=!!identity.activatedAt,totp=!!identity.totpEncrypted,password=!!identity.user.passwordHash;
 if(purpose==='ACTIVATION')return !activated&&!totp&&!password;
 if(purpose==='MFA_RESET')return activated&&!totp&&password;
 if(purpose==='LOGIN'||purpose==='RECOVERY')return activated&&totp&&password;
 return false;
}
export function adminSetupPurpose(identity:AdminState|null):'ACTIVATION'|'MFA_RESET'|null{
 if(adminEligible(identity,'ACTIVATION'))return 'ACTIVATION';
 if(adminEligible(identity,'MFA_RESET'))return 'MFA_RESET';
 return null;
}
export function adminCanRecoverMfa(identity:AdminState|null):boolean{
 return !!identity&&identity.user.active&&identity.user.role==='ADMIN'&&!!identity.activatedAt&&!!identity.user.passwordHash;
}
export const adminScope=(id:string,purpose:AdminPurpose,kind:'otp'|'ticket')=>'admin:'+purpose+':'+kind+':'+id;
export const adminPasswordScope=(id:string)=>'admin:password:'+id;
export const adminRecoveryScope=(id:string)=>'admin:recovery:'+id;
export const normalizeEmail=(value:string)=>value.trim().toLowerCase();
export function normalizeRecoveryCode(value:string){return value.trim().toUpperCase();}
export function newRecoveryCodes(count=RECOVERY_CODE_COUNT){
 const codes=new Set<string>();
 while(codes.size<count){
  const raw=randomBytes(4).toString('hex').toUpperCase();
  codes.add(raw.slice(0,4)+'-'+raw.slice(4));
 }
 return [...codes];
}
export function findMatchingRecoveryHash(hashes:string[],candidateHash:string){
 let matched:string|null=null;
 if(!hashes.length)equalDigest('0'.repeat(64),candidateHash);
 for(const hash of hashes){if(equalDigest(hash,candidateHash))matched=hash;}
 return matched;
}
