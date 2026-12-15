export type FinancialPurpose='SETUP'|'RECOVERY';
export const financialPinScope=(id:string)=>'farmer:financial-pin:'+id;
export const financialOtpScope=(id:string,sessionId:string,phone:string,purpose:FinancialPurpose)=>['farmer:financial-otp',id,sessionId,phone,purpose].join(':');
export function financialAmount(raw:string){if(!/^[1-9]\d{0,15}$/.test(raw))throw new Error('Invalid amount');const n=BigInt(raw);if(n>9000000000000000n)throw new Error('Invalid amount');return n;}
export function financialState(row:{expiresAt:Date;lockedUntil:Date|null},now:Date){if(row.lockedUntil&&row.lockedUntil>now)return 'locked';return row.expiresAt>now?'ok':'invalid';}
type Intent={intentId:string;destinationId:string;amountMinor:bigint;currency:string};
type Grant=Intent&{userId:string;sessionId:string;expiresAt:Date;consumedAt:Date|null};
export function grantMatches(row:Grant,userId:string,sessionId:string,intent:Intent,now:Date){
 return row.userId===userId&&row.sessionId===sessionId&&!row.consumedAt&&row.expiresAt>now&&row.intentId===intent.intentId&&row.destinationId===intent.destinationId&&row.amountMinor===intent.amountMinor&&row.currency===intent.currency;
}
