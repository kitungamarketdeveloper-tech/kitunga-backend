export const REVOCABLE_MISSION_STATES=['ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP'];
export const ACTIVE_MISSION_STATES=[...REVOCABLE_MISSION_STATES,'PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP'];
export const MISSION_STATES=[...ACTIVE_MISSION_STATES,'REJECTED','REVOKED','DELIVERED'];
export const JOURNEY_ACTIONS=['START_PICKUP','ARRIVE_PICKUP','ACK_PICKUP','START_DELIVERY','ARRIVE_DELIVERY'] as const;
export function missionEligible(payment:string,preparation?:string|null){return payment==='PAID_ESCROW'&&preparation==='READY';}
export function nextMission(status:string,action:string,role:string,reason?:string|null){
 if(action==='ACCEPT'&&role==='RIDER'&&status==='ASSIGNED'&&reason==null)return 'ACCEPTED';
 if((action==='REJECT'&&role==='RIDER'&&status==='ASSIGNED'||action==='REVOKE'&&role==='ADMIN'&&REVOCABLE_MISSION_STATES.includes(status))&&reason&&reason.trim().length>=5&&reason.trim().length<=500)return action==='REJECT'?'REJECTED':'REVOKED';
 throw new Error('INVALID_MISSION_TRANSITION');
}
export function nextJourney(status:string,action:string,role:string){
 const steps:Record<string,[string,string,string]>={START_PICKUP:['ACCEPTED','EN_ROUTE_PICKUP','RIDER'],ARRIVE_PICKUP:['EN_ROUTE_PICKUP','AT_PICKUP','RIDER'],ACK_PICKUP:['AT_PICKUP','PICKUP_ACKNOWLEDGED','RIDER'],CONFIRM_HANDOVER:['PICKUP_ACKNOWLEDGED','COLLECTED','FARMER'],START_DELIVERY:['COLLECTED','IN_TRANSIT','RIDER'],ARRIVE_DELIVERY:['IN_TRANSIT','AWAITING_OTP','RIDER']};
 const step=steps[action];if(!step||step[0]!==status||step[2]!==role)throw new Error('INVALID_JOURNEY_TRANSITION');return step[1];
}
export const ARRIVAL_RADIUS_METERS=250;
export const ARRIVAL_MAX_ACCURACY_METERS=100;
