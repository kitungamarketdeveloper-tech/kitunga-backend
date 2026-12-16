export const OTP_MAX_ATTEMPTS=5;
export const OTP_MAX_ISSUES=3;
export const OTP_TTL_MS=300000;
export const OTP_RESEND_MS=60000;
export const INCIDENT_KINDS=['GPS','GOODS','RECIPIENT_UNAVAILABLE','OTHER'] as const;
export function otpScope(missionId:string,issueId:string){return 'delivery-otp:'+missionId+':'+issueId;}
export function otpAvailable(issue:{state:string;expiresAt:Date;otpHash:string|null}|null,now:Date,wrong:number){return !!issue&&issue.state==='SENT'&&!!issue.otpHash&&issue.expiresAt>now&&wrong<OTP_MAX_ATTEMPTS;}
export function wrongOutcome(previous:number){return {remaining:Math.max(0,OTP_MAX_ATTEMPTS-previous-1),locked:previous+1>=OTP_MAX_ATTEMPTS};}
export function canResolveIncident(kind:string){return kind!=='OTP_LOCKED';}
export function recipientPhone(snapshot:unknown){
 if(!snapshot||typeof snapshot!=='object'||!('recipientPhone' in snapshot)||typeof snapshot.recipientPhone!=='string'||!/^\+243[1-9]\d{8}$/.test(snapshot.recipientPhone))return null;
 return snapshot.recipientPhone;
}
