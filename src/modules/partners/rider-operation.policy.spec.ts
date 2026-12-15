import { riderProfileComplete,riderReadiness,locationFresh,operationView,observedTimeValid } from './rider-operation.policy';
import { RiderLocationDto,RiderAvailabilityDto,RiderZoneDto } from './rider-operation.dto';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
describe('Rider operation policy',()=>{
 const now=new Date('2026-12-15T12:00:00Z'),op={zone:'Gombe',available:true,currentMissionId:null,locationObservedAt:now,locationReceivedAt:now};
 const base={active:true,activated:true,profileComplete:true,kycStatus:'APPROVED',op};
 it('requires active account, activation, profile, KYC and zone before availability',()=>{
  expect(riderReadiness(base,now).canGoAvailable).toBe(true);
  for(const v of [{active:false},{activated:false},{profileComplete:false},{kycStatus:'PENDING'},{op:{...op,zone:null}}])expect(riderReadiness({...base,...v},now).canGoAvailable).toBe(false);
 });
 it('distinguishes declared availability from occupation',()=>{
  const busy={...op,currentMissionId:'mission'};
  expect(operationView(busy,now).occupation).toBe('BUSY');
  expect(riderReadiness({...base,op:busy},now).assignable).toBe(false);
  expect(riderReadiness({...base,op:{...op,available:false}},now).assignable).toBe(false);
  expect(riderReadiness(base,now).assignable).toBe(true);
 });
 it('rejects stale or missing locations for assignment',()=>{
  expect(locationFresh(null,now)).toBe(false);expect(locationFresh(op,now)).toBe(true);
  expect(riderReadiness(base,new Date(now.getTime()+300001)).assignable).toBe(false);
  expect(riderReadiness({...base,op:{...op,locationObservedAt:null}},now).canGoAvailable).toBe(true);
 });
 it('rejects old, future and out-of-order location timestamps',()=>{
  expect(observedTimeValid(now,now,null)).toBe(true);
  expect(observedTimeValid(new Date(now.getTime()-60001),now,null)).toBe(false);
  expect(observedTimeValid(new Date(now.getTime()+15001),now,null)).toBe(false);
  expect(observedTimeValid(now,now,now)).toBe(false);
 });
 it('checks vehicle and profile coordinates separately from operation position',()=>{
  const p={firstName:'Jean',lastName:'Kabongo',commune:'Gombe',address:'A',latitude:0,longitude:0,vehicleType:'MOTORCYCLE',vehiclePlate:null,revision:1};
  expect(riderProfileComplete(p)).toBe(true);expect(riderProfileComplete({...p,latitude:null})).toBe(false);expect(riderProfileComplete({...p,vehicleType:'UNKNOWN'})).toBe(false);
 });
 it('validates DTO and rejects self-assignment and invalid coordinates',async()=>{
  expect(await validate(plainToInstance(RiderLocationDto,{latitude:0,longitude:0,observedAt:now.toISOString()}))).toHaveLength(0);
  expect((await validate(plainToInstance(RiderLocationDto,{latitude:91,longitude:0,observedAt:now.toISOString()}))).length).toBeGreaterThan(0);
  expect((await validate(plainToInstance(RiderAvailabilityDto,{available:true,currentMissionId:'x'}),{whitelist:true,forbidNonWhitelisted:true})).length).toBeGreaterThan(0);
  expect((await validate(plainToInstance(RiderZoneDto,{zone:'  ',reason:'Nouveau secteur'}))).length).toBeGreaterThan(0);
 });
});
