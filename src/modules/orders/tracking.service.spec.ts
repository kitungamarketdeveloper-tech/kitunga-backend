import { TrackingService } from './tracking.service';
import type { PrismaService } from '../../database/prisma.service';
import type { RedisService } from '../../database/redis.service';
import type { RoutingService } from './routing.service';
describe('Mission tracking access',()=>{
 const i={userId:'buyer',sessionId:'s',role:'CUSTOMER',phone:'+243812345678'};
 function fixture(){
  const now=new Date(),point={id:1n,missionId:'m',latitude:-4.321987,longitude:15.301234,accuracy:15,observedAt:now,receivedAt:now};
  const m={id:'m',revision:3,reference:'KTM1',status:'IN_TRANSIT',riderId:'r',currentOperation:{userId:'r'},rider:{active:true,role:'RIDER'},order:{preparation:{status:'READY'},pickupSnapshot:{latitude:-4.2,longitude:15.2},checkout:{status:'PAID_ESCROW',deliverySnapshot:{latitude:-4.4,longitude:15.4}}}};
  const tx={session:{findUnique:jest.fn().mockResolvedValue({userId:i.userId,expiresAt:new Date(now.getTime()+60000),revokedAt:null,user:{active:true,role:'CUSTOMER'}})},riderMission:{findFirst:jest.fn().mockResolvedValue(m)},farmerOrder:{findFirst:jest.fn().mockResolvedValue(null)},missionEvent:{findFirst:jest.fn().mockResolvedValue({createdAt:new Date(now.getTime()-1000)})},missionTrackingPoint:{findFirst:jest.fn().mockResolvedValue(point)},accessAudit:{create:jest.fn()}};
  const db={$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  const redis={client:{get:jest.fn().mockResolvedValue(null),set:jest.fn().mockResolvedValue('OK')}};
  const routing={route:jest.fn().mockResolvedValue(null)};
  return {m,tx,point,routing,svc:new TrackingService(db as unknown as PrismaService,redis as unknown as RedisService,routing as unknown as RoutingService)};
 }
 it('binds customer tracking to its order and returns only approximate post-departure GPS',async()=>{const {svc,tx}=fixture();const res=await svc.snapshot(i,'order','CUSTOMER');expect(tx.riderMission.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({orderId:'order',order:{checkout:{customerId:i.userId}}})}));expect(tx.missionTrackingPoint.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({missionId:'m',observedAt:{gte:expect.any(Date)},receivedAt:{gte:expect.any(Date)}})}));expect(res).toMatchObject({mission:{reference:'KTM1'},locationStatus:'LIVE',location:{latitude:-4.322,longitude:15.301,accuracy:null}});expect(res.mission).not.toHaveProperty('id');});
 it('hides pickup locations and never invokes routing before customer delivery',async()=>{const {svc,m,tx,routing}=fixture();m.status='EN_ROUTE_PICKUP';expect(await svc.snapshot(i,'order','CUSTOMER',true)).toMatchObject({location:null,routing:null,locationStatus:'UNAVAILABLE'});expect(tx.missionTrackingPoint.findFirst).not.toHaveBeenCalled();expect(routing.route).not.toHaveBeenCalled();});
 it('hides stale GPS and stops access on session revocation',async()=>{const {svc,tx,point,routing}=fixture();point.observedAt=new Date(Date.now()-61000);expect(await svc.snapshot(i,'order','CUSTOMER',true)).toMatchObject({location:null,locationStatus:'STALE',routing:null});expect(routing.route).not.toHaveBeenCalled();tx.session.findUnique.mockResolvedValue(null);await expect(svc.snapshot(i,'order','CUSTOMER')).rejects.toThrow();});
 it('returns Google estimates only for explicit requests and never sends a precise route to Market',async()=>{
  const {svc,routing,point,m}=fixture();
  const result={provider:'GOOGLE_ROUTES',travelMode:'DRIVE',roadDistanceMeters:1200,durationSeconds:60,calculatedAt:new Date().toISOString()};
  routing.route.mockResolvedValue(result);
  expect((await svc.snapshot(i,'order','CUSTOMER')).routing).toBeNull();
  expect(routing.route).not.toHaveBeenCalled();
  const response=await svc.snapshot(i,'order','CUSTOMER',true);
  expect(response.routing).toMatchObject(result);
  expect(response.routing).not.toHaveProperty('encodedPolyline');
  expect(routing.route).toHaveBeenCalledWith(i.userId,expect.objectContaining({latitude:point.latitude}),m.order.checkout.deliverySnapshot);
 });
 it('discards route after mission changes and reauthorizes after a provider request',async()=>{
  const {svc,routing,m,tx}=fixture();
  const result={provider:'GOOGLE_ROUTES',travelMode:'DRIVE',roadDistanceMeters:1200,durationSeconds:60,calculatedAt:new Date().toISOString()};
  routing.route.mockImplementationOnce(async()=>{m.revision++;return result;});
  expect((await svc.snapshot(i,'order','CUSTOMER',true)).routing).toBeNull();
  routing.route.mockImplementationOnce(async()=>{tx.session.findUnique.mockResolvedValue(null);return result;});
  await expect(svc.snapshot(i,'order','CUSTOMER',true)).rejects.toThrow();
 });
 it('refuses an order that does not belong to the user',async()=>{const {svc,tx}=fixture();tx.riderMission.findFirst.mockResolvedValue(null);await expect(svc.snapshot(i,'another-order','CUSTOMER')).rejects.toThrow();});
});
