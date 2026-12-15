export type AdminPurpose='ACTIVATION'|'RECOVERY'|'LOGIN';
type AdminState={activatedAt:Date|null;totpEncrypted:string|null;user:{role:string;active:boolean;passwordHash:string|null}};
export function adminEligible(identity:AdminState|null,purpose:AdminPurpose):boolean{
 if(!identity||!identity.user.active||identity.user.role!=='ADMIN')return false;
 return purpose==='ACTIVATION'?!identity.activatedAt&&!identity.totpEncrypted&&!identity.user.passwordHash:!!identity.activatedAt&&!!identity.totpEncrypted&&!!identity.user.passwordHash;
}
export const adminScope=(id:string,purpose:AdminPurpose,kind:'otp'|'ticket')=>'admin:'+purpose+':'+kind+':'+id;
export const adminPasswordScope=(id:string)=>'admin:password:'+id;
export const normalizeEmail=(value:string)=>value.trim().toLowerCase();
