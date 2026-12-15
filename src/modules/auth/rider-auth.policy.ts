export type RiderPurpose='ACTIVATION'|'RECOVERY';
type RiderAccount={role:string;active:boolean;passwordHash:string|null;riderIdentity:{activatedAt:Date|null}|null};
export function riderAccount<T extends RiderAccount>(user:T|null|undefined):user is T {
 return !!user&&user.role==='RIDER'&&user.active&&!!user.riderIdentity;
}
export function riderEligible(user:RiderAccount|null,purpose:RiderPurpose):boolean{
 if(!riderAccount(user))return false;
 return purpose==='ACTIVATION'?!user.riderIdentity!.activatedAt&&!user.passwordHash:!!user.riderIdentity!.activatedAt&&!!user.passwordHash;
}
export const riderScopes=(phone:string,purpose:RiderPurpose)=>({otp:'rider:'+purpose+':otp:'+phone,ticket:'rider:'+purpose+':ticket:'+phone});
export const riderPasswordScope=(id:string)=>'rider:password:'+id;
