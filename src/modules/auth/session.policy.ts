import { isIP } from 'node:net';
export type SessionContext={originIp:string|null;userAgent:string|null};
export type LoginRole='CUSTOMER'|'FARMER'|'RIDER'|'ADMIN';
export type LoginOutcome='SUCCESS'|'FAILED'|'LOCKED'|'MFA_REQUIRED'|'REPLAY';
export type LoginStage='ENROLL'|'PIN'|'PASSWORD'|'MFA'|'REFRESH';
export function sessionContext(ip:string|undefined,agent:string|undefined):SessionContext{
 return {originIp:ip&&isIP(ip)?ip:null,userAgent:agent?.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,256)||null};
}
export function sessionStatus(row:{expiresAt:Date;revokedAt:Date|null},now:Date){return row.revokedAt?'REVOKED':row.expiresAt<=now?'EXPIRED':'ACTIVE';}
export function activityDue(lastSeenAt:Date|null,now:Date){return !lastSeenAt||now.getTime()-lastSeenAt.getTime()>=60000;}
export function accountStatus(user:{role:string;active:boolean;passwordHash:string|null;riderIdentity:{activatedAt:Date|null}|null;adminIdentity:{activatedAt:Date|null}|null}){
 if(!user.active)return 'SUSPENDED';
 if(user.role==='FARMER'&&!user.passwordHash)return 'PENDING_ACTIVATION';
 if(user.role==='RIDER'&&(!user.passwordHash||!user.riderIdentity?.activatedAt))return 'PENDING_ACTIVATION';
 if(user.role==='ADMIN'&&(!user.passwordHash||!user.adminIdentity?.activatedAt))return 'PENDING_ACTIVATION';
 return 'ACTIVE';
}
