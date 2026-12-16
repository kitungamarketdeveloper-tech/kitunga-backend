import { missionEligible,nextMission } from './mission.policy';
import { AssignMissionDto,RiderMissionDecisionDto } from './missions.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Mission policy',()=>{
 it('requires escrow and ready preparation together',()=>{expect(missionEligible('PAID_ESCROW','READY')).toBe(true);expect(missionEligible('DELIVERY_QUOTED','READY')).toBe(false);expect(missionEligible('PAID_ESCROW','PREPARING')).toBe(false);});
 it('permits acceptance only from assigned by Rider',()=>{expect(nextMission('ASSIGNED','ACCEPT','RIDER')).toBe('ACCEPTED');expect(()=>nextMission('ASSIGNED','ACCEPT','ADMIN')).toThrow();expect(()=>nextMission('ACCEPTED','ACCEPT','RIDER')).toThrow();});
 it('requires reasons for rejection and revocation and prevents terminal reuse',()=>{expect(nextMission('ASSIGNED','REJECT','RIDER','Indisponible')).toBe('REJECTED');expect(nextMission('ACCEPTED','REVOKE','ADMIN','Changement de Rider')).toBe('REVOKED');expect(()=>nextMission('ACCEPTED','REJECT','RIDER','Indisponible')).toThrow();expect(()=>nextMission('REVOKED','ACCEPT','RIDER')).toThrow();expect(()=>nextMission('ASSIGNED','REJECT','RIDER')).toThrow();});
 it('validates assignment and decision DTOs',async()=>{const id='10000000-0000-4000-8000-000000000001';expect(await validate(plainToInstance(AssignMissionDto,{riderId:id,requestId:id}))).toHaveLength(0);expect((await validate(plainToInstance(RiderMissionDecisionDto,{requestId:id,expectedRevision:1,action:'REVOKE'}))).length).toBeGreaterThan(0);});
});
