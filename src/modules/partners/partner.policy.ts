export const PARTNER_ROLES=['FARMER','RIDER'] as const;
export type PartnerRole=typeof PARTNER_ROLES[number];
export const KYC_STATUSES=['PENDING','APPROVED','REJECTED','SUPERSEDED','CHANGES_REQUESTED'] as const;
export const OPERATORS=['MPESA','ORANGE_MONEY','AIRTEL_MONEY'] as const;
export const VEHICLE_TYPES=['MOTORCYCLE','BICYCLE','CAR','OTHER'] as const;
export function isPartner(role:string):role is PartnerRole{return role==='FARMER'||role==='RIDER';}
export function effectiveKyc(revision:number,request:{revision:number;status:string;payoutVerified:boolean}|null){
 if(!request||request.revision!==revision||request.status==='SUPERSEDED')return {status:'NOT_SUBMITTED',payoutVerified:false};
 return {status:request.status,payoutVerified:request.status==='APPROVED'&&request.payoutVerified};
}
export function validReview(role:PartnerRole,decision:string,verified:boolean){
 return isPartner(role)&&['APPROVED','REJECTED','CHANGES_REQUESTED'].includes(decision)&&!verified;
}
