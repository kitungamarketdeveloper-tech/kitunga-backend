export function marketAccount<T extends {role:string;active:boolean}>(user:T|null|undefined):user is T {return !!user&&user.role==='CUSTOMER'&&user.active;}
export const recoveryScopes=(phone:string)=>({otp:'market:pin-recovery:otp:'+phone,ticket:'market:pin-recovery:ticket:'+phone});
type Challenge={expiresAt:Date;lockedUntil:Date|null;ticketHash:string|null;ticketExpiresAt:Date|null};
export function recoveryState(row:Challenge,now:Date,stage:'otp'|'ticket'):'ok'|'invalid'|'locked'{
 if(row.lockedUntil&&row.lockedUntil>now)return 'locked';
 if(stage==='otp')return !row.ticketHash&&row.expiresAt>now?'ok':'invalid';
 return row.ticketHash&&row.ticketExpiresAt&&row.ticketExpiresAt>now?'ok':'invalid';
}
