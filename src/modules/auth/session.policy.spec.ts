import { sessionContext,sessionStatus,activityDue,accountStatus } from './session.policy';
describe('Session and directory policy',()=>{
 const now=new Date(),future=new Date(now.getTime()+60000);
 it('accepts observed IPv4/IPv6 and sanitizes untrusted user-agent',()=>{
  expect(sessionContext('127.0.0.1','abc\nxyz')).toEqual({originIp:'127.0.0.1',userAgent:'abc xyz'});
  expect(sessionContext('::1','x'.repeat(500)).userAgent).toHaveLength(256);expect(sessionContext('forged',undefined)).toEqual({originIp:null,userAgent:null});
 });
 it('distinguishes active, expired and revoked sessions',()=>{
  expect(sessionStatus({expiresAt:future,revokedAt:null},now)).toBe('ACTIVE');
  expect(sessionStatus({expiresAt:now,revokedAt:null},now)).toBe('EXPIRED');
  expect(sessionStatus({expiresAt:future,revokedAt:now},now)).toBe('REVOKED');
 });
 it('throttles session activity writes to one minute',()=>{
  expect(activityDue(null,now)).toBe(true);expect(activityDue(now,now)).toBe(false);expect(activityDue(new Date(now.getTime()-60000),now)).toBe(true);
 });
 it('separates suspension and activation from business verification',()=>{
  const base={role:'CUSTOMER',active:true,passwordHash:null,riderIdentity:null,adminIdentity:null};
  expect(accountStatus(base)).toBe('ACTIVE');expect(accountStatus({...base,active:false})).toBe('SUSPENDED');
  for(const role of ['FARMER','RIDER','ADMIN'])expect(accountStatus({...base,role})).toBe('PENDING_ACTIVATION');
  expect(accountStatus({...base,role:'FARMER',passwordHash:'h'})).toBe('ACTIVE');
  expect(accountStatus({...base,role:'RIDER',passwordHash:'h',riderIdentity:{activatedAt:now}})).toBe('ACTIVE');
 });
});
