import { VEHICLE_TYPES } from './partner.policy';
export const LOCATION_MAX_AGE_MS=300000;
export const LOCATION_MIN_INTERVAL_MS=10000;
export type RiderProfileFields={firstName:string;lastName:string;commune:string;address:string;latitude:number|null;longitude:number|null;vehicleType:string|null;vehiclePlate:string|null;revision:number};
export type RiderOpFields={zone:string|null;available:boolean;currentMissionId:string|null;locationObservedAt:Date|null;locationReceivedAt:Date|null};
export function riderProfileComplete(p:RiderProfileFields|null|undefined){
 return !!p&&[p.firstName,p.lastName,p.commune,p.address].every(v=>!!v.trim())&&VEHICLE_TYPES.includes(p.vehicleType as typeof VEHICLE_TYPES[number])&&p.latitude!==null&&p.longitude!==null&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180;
}
export function locationFresh(op:RiderOpFields|null|undefined,now:Date){
 return !!op?.locationObservedAt&&!!op.locationReceivedAt&&op.locationObservedAt.getTime()<=now.getTime()+15000&&now.getTime()-op.locationObservedAt.getTime()<=LOCATION_MAX_AGE_MS&&now.getTime()-op.locationReceivedAt.getTime()<=LOCATION_MAX_AGE_MS;
}
export function operationView(op:RiderOpFields|null|undefined,now:Date){
 return {zone:op?.zone??null,available:op?.available??false,occupation:op?.currentMissionId?'BUSY':'FREE',currentMissionId:op?.currentMissionId??null,locationFresh:locationFresh(op,now),locationObservedAt:op?.locationObservedAt??null};
}
export function riderReadiness(input:{active:boolean;activated:boolean;profileComplete:boolean;kycStatus:string;op:RiderOpFields|null|undefined},now:Date){
 const reasons:string[]=[];
 if(!input.active)reasons.push('ACCOUNT_SUSPENDED');
 if(!input.activated)reasons.push('ACCOUNT_NOT_ACTIVATED');
 if(!input.profileComplete)reasons.push('PROFILE_INCOMPLETE');
 if(input.kycStatus!=='APPROVED')reasons.push('KYC_NOT_APPROVED');
 if(!input.op?.zone?.trim())reasons.push('ZONE_NOT_ASSIGNED');
 const canGoAvailable=reasons.length===0;
 if(!input.op?.available)reasons.push('UNAVAILABLE');
 if(input.op?.currentMissionId)reasons.push('BUSY');
 if(!locationFresh(input.op,now))reasons.push('LOCATION_STALE_OR_MISSING');
 return {canGoAvailable,assignable:reasons.length===0,reasons};
}
export function observedTimeValid(observed:Date,now:Date,previous:Date|null){
 const t=observed.getTime(),n=now.getTime();
 return Number.isFinite(t)&&t>=n-60000&&t<=n+15000&&(!previous||t>previous.getTime());
}
