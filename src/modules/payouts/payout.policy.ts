export const OPERATORS=['MPESA','ORANGE_MONEY','AIRTEL_MONEY'] as const;
export type OperatorCode=typeof OPERATORS[number];
export function destinationEligible(row:{userId:string;status:string;profileRevision:number;protectedUntil:Date;operator:{active:boolean}}|null,userId:string,revision:number,now:Date){
 return !!row&&row.userId===userId&&row.status==='VERIFIED'&&row.profileRevision===revision&&row.protectedUntil<=now&&row.operator.active;
}
export const payoutOtpScope=(id:string,userId:string,sessionId:string,phone:string,operator:string)=>['payout',id,userId,sessionId,phone,operator].join(':');
