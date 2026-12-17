import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { randomUUID, randomInt } from 'node:crypto';
import { PrismaService } from '../src/database/prisma.service';
import { configureApp } from '../src/bootstrap';
import { validateEnvironment } from '../src/config/environment';
import { AuthGuard } from '../src/modules/auth/auth.guard';
import { PermissionsGuard } from '../src/modules/roles/permissions.guard';
import { GpsSignalSweep } from '../src/modules/alerts/gps-signal-sweep';
import { AdminFleetController } from '../src/modules/orders/fleet-tracking.controller';
import { FleetSummaryService } from '../src/modules/orders/fleet-summary.service';
import { FleetTrackingService } from '../src/modules/orders/fleet-tracking.service';
import { AuthRateLimit } from '../src/modules/auth/rate-limit.service';
import { DashboardController } from '../src/modules/dashboard/dashboard.controller';
import { DashboardService } from '../src/modules/dashboard/dashboard.service';
import { AlertsController } from '../src/modules/alerts/alerts.controller';
import { AlertsService } from '../src/modules/alerts/alerts.service';
import { AuditController } from '../src/modules/audit/audit.controller';
import { AuditService } from '../src/modules/audit/audit.service';
import { LedgerController } from '../src/modules/ledger/ledger.controller';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import { AdminRiderPayController } from '../src/modules/rider-pay/rider-pay.controller';
import { RiderPayService } from '../src/modules/rider-pay/rider-pay.service';
import { AdminEscrowController } from '../src/modules/escrow/escrow.controller';
import { EscrowService } from '../src/modules/escrow/escrow.service';
import { DisputesController } from '../src/modules/disputes/disputes.controller';
import { DisputesService } from '../src/modules/disputes/disputes.service';
import { ReconciliationController } from '../src/modules/reconciliation/reconciliation.controller';
import { ReconciliationService } from '../src/modules/reconciliation/reconciliation.service';
import { UsersController, OwnSessionsController, SecurityRegistryController } from '../src/modules/users/users.controller';
import { UsersService } from '../src/modules/users/users.service';

const enabled=process.env.RUN_DB_INTEGRATION==='1';
(enabled?describe:describe.skip)('Admin HTTP contracts (real guards, controllers, services, PostgreSQL)',()=>{
 let app:INestApplication,db:PrismaService,jwt:JwtService;
 type Actor={id:string;sessionId:string;token:string};
 let admin:Actor,limited:Actor,noMfa:Actor;
 async function actor(permissions:string[],superAdmin=false,mfa=true):Promise<Actor>{
  const user=await db.user.create({data:{phone:'+2438'+String(randomInt(0,100000000)).padStart(8,'0'),pinHash:'ci-only-unusable',role:'ADMIN',superAdmin,permissions:{create:permissions.map(permission=>({permission}))}}});
  const s=await db.session.create({data:{userId:user.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:mfa?new Date():null,createdAt:new Date()}});
  return {id:user.id,sessionId:s.id,token:await jwt.signAsync({sub:user.id,sid:s.id})};
 }
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(url.pathname!=='/kitunga_inventory_ci'||!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('Disposable local CI database required');
  const module=await Test.createTestingModule({
   imports:[JwtModule.register({secret:'ci-only-contract-test-key-not-for-production',signOptions:{algorithm:'HS256',issuer:'kitunga-backend',audience:'kitunga-apps',expiresIn:900},verifyOptions:{algorithms:['HS256'],issuer:'kitunga-backend',audience:'kitunga-apps'}})],
   controllers:[AdminFleetController,DashboardController,AlertsController,AuditController,LedgerController,AdminRiderPayController,AdminEscrowController,DisputesController,ReconciliationController,UsersController,OwnSessionsController,SecurityRegistryController],
   providers:[{provide:AuthRateLimit,useValue:{check:async()=>undefined}},FleetSummaryService,FleetTrackingService,PrismaService,AuthGuard,PermissionsGuard,DashboardService,AlertsService,AuditService,LedgerService,RiderPayService,EscrowService,DisputesService,ReconciliationService,UsersService]
  }).compile();
  app=module.createNestApplication();
  configureApp(app,validateEnvironment({NODE_ENV:'test',DATABASE_URL:process.env.DATABASE_URL,REDIS_URL:'redis://localhost',SWAGGER_ENABLED:'false',PAYMENT_PROVIDER:'disabled'}));
  await app.init();db=app.get(PrismaService);jwt=app.get(JwtService);await db.$connect();
  admin=await actor([],true);limited=await actor(['orders.read']);noMfa=await actor([],true,false);
 },30000);
 afterAll(async()=>{if(app)await app.close();});
 const get=(path:string,a?:Actor)=>{const q=request(app.getHttpServer()).get('/api/v1/'+path);return a?q.set('Authorization','Bearer '+a.token):q;};
 const post=(path:string,a:Actor,body:object={})=>request(app.getHttpServer()).post('/api/v1/'+path).set('Authorization','Bearer '+a.token).send(body);
 const put=(path:string,a:Actor,body:object)=>request(app.getHttpServer()).put('/api/v1/'+path).set('Authorization','Bearer '+a.token).send(body);
 function page(body:any,limit=20){expect(body).toMatchObject({items:expect.any(Array),total:expect.any(Number),page:1,limit});expect(body.items.length).toBeLessThanOrEqual(limit);expect(body.total).toBeGreaterThanOrEqual(body.items.length);}
 it('rejects unauthenticated and non-MFA administrators, isolates dashboard by permission',async()=>{
  await get('dashboard?days=7').expect(401);
  await get('dashboard?days=7',noMfa).expect(401);
  const d=(await get('dashboard?days=7',limited).expect(200)).body;
  expect(d).toMatchObject({role:'ADMIN',activity:expect.any(Array),recentOrders:expect.any(Array),protectedFunds:null,deliveries:null,openDisputes:null});
  expect(d.activity).toHaveLength(7);
  await get('dashboard?days=0',admin).expect(400);
  await get('admin/ledger/accounts',limited).expect(403);
  await get('admin/alerts',limited).expect(403);
  await get('admin/audit',limited).expect(403);
  await get('admin/security/login-events',limited).expect(403);
 });
 it('isolates GPS alert source with both location and mission permissions',async()=>{
  const missionOnly=await actor(['alerts.read','alerts.acknowledge','missions.read']);
  const gpsReader=await actor(['alerts.read','alerts.acknowledge','missions.read','riders.location.read']);
  await get('admin/alerts?source=GPS_SIGNAL',missionOnly).expect(403);
  await get('admin/alerts?source=GPS_SIGNAL',gpsReader).expect(200);
  await get('admin/alerts?source=GPS_STATIONARY',missionOnly).expect(403);
  await get('admin/alerts?source=GPS_STATIONARY',gpsReader).expect(200);
  await get('admin/alerts?source=PICKUP_DELAY',missionOnly).expect(200);
  await get('admin/alerts?source=DELIVERY_DELAY',missionOnly).expect(200);
  await get('admin/alerts?source=GPS_SIGNAL',noMfa).expect(401);
  const result=await new GpsSignalSweep(db).sweep();
  expect(result).toMatchObject({opened:expect.any(Number),closed:expect.any(Number)});
 });
 it('returns global fleet aggregates through real SQL and guards',async()=>{
  await get('admin/tracking/fleet/summary').expect(401);
  await get('admin/tracking/fleet/summary',limited).expect(403);
  await get('admin/tracking/fleet/summary',noMfa).expect(401);
  const response=await get('admin/tracking/fleet/summary',admin).expect(200);
  expect(response.headers['cache-control']).toContain('no-store');
  const summary=response.body;
  expect(summary).toMatchObject({asOf:expect.any(String),total:expect.any(Number),zones:expect.any(Array)});
  expect(summary.total).toBe(await db.riderMission.count({where:{closedAt:null}}));
  expect(summary.total).toBe(summary.live+summary.stale+summary.missing+summary.notExpected);
  expect(summary.attention).toBe(summary.stale+summary.missing);
  expect(summary.zones.reduce((sum:number,row:{total:number})=>sum+row.total,0)).toBe(summary.total);
  expect(JSON.stringify(summary)).not.toContain('latitude');
 });
 it('matches paginated read contracts and exact string amounts',async()=>{
  for(const path of ['admin/users','admin/security/sessions','admin/security/login-events','auth/sessions','admin/escrow','disputes','admin/rider-pay/earnings','admin/rider-pay/settlements','admin/ledger/accounts','admin/ledger/journals','admin/reconciliation/runs','admin/reconciliation/findings','admin/alerts']){
   const d=(await get(path+'?page=1&limit=20',admin).expect(200)).body;page(d);
  }
  const audit=(await get('admin/audit?page=1&limit=20',admin).expect(200)).body;page({...audit,total:audit.summary?.total});expect(audit.summary).toMatchObject({total:expect.any(Number),administrators:expect.any(Number),categories:expect.any(Number)});
  const matrix=(await get('admin/security/access-matrix',admin).expect(200)).body;
  expect(matrix.roles.map((x:any)=>x.code).sort()).toEqual(['ADMIN','CUSTOMER','FARMER','RIDER']);
  expect(matrix.rows).toEqual(expect.arrayContaining([expect.objectContaining({code:'AUDIT',grantedToCurrentAdmin:true})]));
  const balance=(await get('admin/ledger/trial-balance',admin).expect(200)).body;
  expect(balance.currencies.map((x:any)=>x.currency)).toEqual(['USD','CDF']);
  for(const row of balance.currencies){expect(row.debitTotal).toMatch(/^\d+$/);expect(row.creditTotal).toMatch(/^\d+$/);expect(row.difference).toMatch(/^-?\d+$/);expect(row.balanced).toBe(true);}
  const controls=(await get('admin/reconciliation/controls',admin).expect(200)).body;
  expect(controls.controls).toHaveLength(7);for(const row of controls.controls)expect(row.count).toMatch(/^\d+$/);
  expect(Array.isArray((await get('admin/alerts/summary',admin).expect(200)).body)).toBe(true);
  expect(Array.isArray((await get('admin/rider-pay/rules',admin).expect(200)).body)).toBe(true);
 });
 it('rejects unknown query fields, invalid money and protected administrative revocation',async()=>{
  await get('admin/ledger/accounts?unexpected=1',admin).expect(400);
  await get('admin/alerts?priority=3',admin).expect(400);
  await put('admin/rider-pay/rules',admin,{currency:'USD',amount:'1.25'}).expect(400);
  await post('admin/users/'+admin.id+'/sessions/revoke',admin,{reason:'Test revocation'}).expect(403);
  await post('admin/users/'+limited.id+'/sessions/revoke',admin,{reason:'x'}).expect(400);
  await post('admin/users/'+limited.id+'/sessions/revoke',admin,{reason:'Test revocation'}).expect(200);
  await get('dashboard?days=7',limited).expect(401);
 });
 it('revokes a personal session without invalidating the current one and redacts audit data',async()=>{
  const other=await db.session.create({data:{userId:admin.id,expiresAt:new Date(Date.now()+600000),mfaVerifiedAt:new Date(),createdAt:new Date()}});
  await post('auth/sessions/revoke-others',admin).expect(204);
  expect((await db.session.findUniqueOrThrow({where:{id:other.id}})).revokedAt).not.toBeNull();
  await get('auth/sessions?page=1&limit=20',admin).expect(200);
  const target=randomUUID();const saved=await db.accessAudit.create({data:{actorId:admin.id,targetId:target,action:'USER_STATUS',details:{before:true,after:false,reason:'test token private-value',secret:'not returned'}}});
  const e=(await get('admin/audit/'+saved.id,admin).expect(200)).body;
  expect(e.details).toMatchObject({before:true,after:false});expect(e.details).not.toHaveProperty('secret');expect(e.details.reason).not.toContain('private-value');
 });
});
