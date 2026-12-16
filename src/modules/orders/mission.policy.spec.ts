import { missionEligible,nextMission,nextJourney,ACTIVE_MISSION_STATES,REVOCABLE_MISSION_STATES } from './mission.policy';
import { AssignMissionDto,RiderMissionDecisionDto } from './missions.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Mission policy',()=>{
 it('requires escrow and ready preparation together',()=>{expect(missionEligible('PAID_ESCROW','READY')).toBe(true);expect(missionEligible('DELIVERY_QUOTED','READY')).toBe(false);expect(missionEligible('PAID_ESCROW','PREPARING')).toBe(false);});
 it('permits acceptance only from assigned by Rider',()=>{expect(nextMission('ASSIGNED','ACCEPT','RIDER')).toBe('ACCEPTED');expect(()=>nextMission('ASSIGNED','ACCEPT','ADMIN')).toThrow();expect(()=>nextMission('ACCEPTED','ACCEPT','RIDER')).toThrow();});
 it('requires reasons for rejection and revocation and prevents terminal reuse',()=>{expect(nextMission('ASSIGNED','REJECT','RIDER','Indisponible')).toBe('REJECTED');expect(nextMission('ACCEPTED','REVOKE','ADMIN','Changement de Rider')).toBe('REVOKED');expect(()=>nextMission('ACCEPTED','REJECT','RIDER','Indisponible')).toThrow();expect(()=>nextMission('REVOKED','ACCEPT','RIDER')).toThrow();expect(()=>nextMission('ASSIGNED','REJECT','RIDER')).toThrow();});
 it('validates assignment and decision DTOs',async()=>{const id='10000000-0000-4000-8000-000000000001';expect(await validate(plainToInstance(AssignMissionDto,{riderId:id,requestId:id}))).toHaveLength(0);expect((await validate(plainToInstance(RiderMissionDecisionDto,{requestId:id,expectedRevision:1,action:'REVOKE'}))).length).toBeGreaterThan(0);});
});

describe('Collection and delivery',()=>{
 it('requires exact sequence and two distinct roles for handover',()=>{
  let s='ACCEPTED';
  for(const [action,role,expected] of [['START_PICKUP','RIDER','EN_ROUTE_PICKUP'],['ARRIVE_PICKUP','RIDER','AT_PICKUP'],['ACK_PICKUP','RIDER','PICKUP_ACKNOWLEDGED'],['CONFIRM_HANDOVER','FARMER','COLLECTED'],['START_DELIVERY','RIDER','IN_TRANSIT'],['ARRIVE_DELIVERY','RIDER','AWAITING_OTP']]){
   s=nextJourney(s,action,role);expect(s).toBe(expected);
  }
  expect(()=>nextJourney(s,'CONFIRM_DELIVERY','RIDER')).toThrow();
 });
 it('prevents self confirmation and skipping pickup or delivery stages',()=>{expect(()=>nextJourney('PICKUP_ACKNOWLEDGED','CONFIRM_HANDOVER','RIDER')).toThrow();expect(()=>nextJourney('AT_PICKUP','CONFIRM_HANDOVER','FARMER')).toThrow();expect(()=>nextJourney('ACCEPTED','START_DELIVERY','RIDER')).toThrow();});
 it('retains occupation and prevents ordinary revocation once custody is asserted',()=>{for(const s of ['PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP']){expect(ACTIVE_MISSION_STATES).toContain(s);expect(REVOCABLE_MISSION_STATES).not.toContain(s);expect(()=>nextMission(s,'REVOKE','ADMIN','Correction administrative')).toThrow();}expect(nextMission('AT_PICKUP','REVOKE','ADMIN','Correction administrative')).toBe('REVOKED');});
});
