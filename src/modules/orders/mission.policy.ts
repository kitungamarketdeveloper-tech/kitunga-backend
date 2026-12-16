export const ACTIVE_MISSION_STATES=['ASSIGNED','ACCEPTED'];
export const MISSION_STATES=['ASSIGNED','ACCEPTED','REJECTED','REVOKED'];
export function missionEligible(payment:string,preparation?:string|null){return payment==='PAID_ESCROW'&&preparation==='READY';}
export function nextMission(status:string,action:string,role:string,reason?:string|null){
 if(action==='ACCEPT'&&role==='RIDER'&&status==='ASSIGNED'&&reason==null)return 'ACCEPTED';
 if((action==='REJECT'&&role==='RIDER'&&status==='ASSIGNED'||action==='REVOKE'&&role==='ADMIN'&&ACTIVE_MISSION_STATES.includes(status))&&reason&&reason.trim().length>=5&&reason.trim().length<=500)return action==='REJECT'?'REJECTED':'REVOKED';
 throw new Error('INVALID_MISSION_TRANSITION');
}
