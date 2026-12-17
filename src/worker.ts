import 'dotenv/config';
import { writeFile, unlink } from 'node:fs/promises';
import { Worker } from 'bullmq';
import { PrismaService } from './database/prisma.service';
import { StorageService } from './modules/media/storage.service';
import { MediaCleanupService } from './modules/media/media-cleanup.service';
import { CheckoutExpiryService } from './modules/orders/checkout-expiry.service';
import { InventoryService } from './modules/inventory/inventory.service';
import { LedgerService } from './modules/ledger/ledger.service';
import { CommissionService } from './modules/wallet/commission.service';
import { PaymentService } from './modules/payments/payment.service';
import { ConfiguredPaymentProvider } from './modules/payments/payment.provider';
import { DisbursementService } from './modules/disbursements/disbursement.service';
import { ConfiguredDisbursementProvider } from './modules/disbursements/disbursement.provider';
import { FinancialPinService } from './modules/auth/financial-pin.service';
import { ConfiguredSmsSender } from './modules/auth/sms.service';
import { AuthRateLimit } from './modules/auth/rate-limit.service';
import { authConfig } from './modules/auth/auth.config';
import { RedisService } from './database/redis.service';
import { ReconciliationPoller } from './modules/reconciliation/reconciliation-poller';
import { MissionDelaySweep, MISSION_DELAY_INTERVAL_MS } from './modules/alerts/mission-delay-sweep';
import { GpsStationarySweep, STATIONARY_SWEEP_INTERVAL_MS } from './modules/alerts/gps-stationary-sweep';
import { GpsSignalSweep, GPS_SWEEP_INTERVAL_MS } from './modules/alerts/gps-signal-sweep';
import { validateEnvironment } from './config/environment';
// Infrastructure probe only. Business queues will be introduced with their modules.
async function main() {
  const env = validateEnvironment(process.env);
  const url = new URL(env.redisUrl);
  const connection = {
    host: url.hostname,
    port: Number(url.port || '6379'),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || '0'),
    tls: url.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
  const worker = new Worker('kitunga.infrastructure', async job => {
    if (job.name !== 'ping') throw new Error('Unsupported infrastructure job');
    return { status: 'ok' };
  }, { connection, concurrency: 1 });
  worker.on('error', () => console.error('Worker connection error'));
  const db = new PrismaService();
  const inventory = new InventoryService(db);
  const checkoutExpiry=new CheckoutExpiryService(db,inventory);
  const storage=new StorageService(),media=new MediaCleanupService(db,storage);
  let mediaRunning:Promise<void>|undefined;
  const sweepMedia=()=>{if(mediaRunning)return;mediaRunning=media.sweep().then(()=>undefined).catch(()=>console.error('Media sweep failed')).finally(()=>{mediaRunning=undefined;});};
  const mediaTimer=setInterval(sweepMedia,300000);sweepMedia();
  let running: Promise<void> | undefined;
  const sweep = () => {
    if (running) return;
    running = checkoutExpiry.expireBatch().then(()=>inventory.expireBatch()).then(() => undefined).catch(() => { console.error('Stock expiry sweep failed'); }).finally(() => { running = undefined; });
  };
  const timer = setInterval(sweep, 60_000);
  let trackingRunning:Promise<unknown>|undefined;
  const pruneTracking=()=>{if(trackingRunning)return;trackingRunning=db.$executeRaw`DELETE FROM mission_tracking_points WHERE id IN (SELECT id FROM mission_tracking_points WHERE "receivedAt" < CURRENT_TIMESTAMP-INTERVAL '30 days' ORDER BY "receivedAt" LIMIT 5000)`.catch(()=>console.error('Tracking retention sweep failed')).finally(()=>{trackingRunning=undefined;});};
  const trackingTimer=setInterval(pruneTracking,60000);pruneTracking();
  sweep();
  const gpsAlerts=new GpsSignalSweep(db);
  let gpsAlertsRunning:Promise<unknown>|undefined;
  const sweepGpsAlerts=()=>{if(gpsAlertsRunning)return;gpsAlertsRunning=gpsAlerts.sweep()
    .catch(()=>console.error('GPS signal alert sweep failed')).finally(()=>{gpsAlertsRunning=undefined;});};
  const gpsAlertsTimer=setInterval(sweepGpsAlerts,GPS_SWEEP_INTERVAL_MS);sweepGpsAlerts();
  const stationaryAlerts=new GpsStationarySweep(db);
  let stationaryRunning:Promise<unknown>|undefined;
  const sweepStationary=()=>{if(stationaryRunning)return;stationaryRunning=stationaryAlerts.sweep()
    .catch(()=>console.error('GPS stationary alert sweep failed')).finally(()=>{stationaryRunning=undefined;});};
  const stationaryTimer=setInterval(sweepStationary,STATIONARY_SWEEP_INTERVAL_MS);sweepStationary();
  const delays=new MissionDelaySweep(db,{pickup:env.pickupTargetMinutes,delivery:env.deliveryTargetMinutes});
  let delaysRunning:Promise<unknown>|undefined;
  const sweepDelays=()=>{if(delaysRunning)return;delaysRunning=delays.sweep()
    .catch(()=>console.error('Mission delay sweep failed')).finally(()=>{delaysRunning=undefined;});};
  const delayTimer=setInterval(sweepDelays,MISSION_DELAY_INTERVAL_MS);sweepDelays();
  const provider=new ConfiguredPaymentProvider(env),outProvider=new ConfiguredDisbursementProvider(env);
  let pollRedis:RedisService|undefined,pollTimer:ReturnType<typeof setInterval>|undefined,pollRunning:Promise<void>|undefined;
  if(provider.enabled&&outProvider.enabled){
   const cfg=authConfig(process.env),ledger=new LedgerService(db);
   pollRedis=new RedisService(env);
   const rate=new AuthRateLimit(pollRedis),pin=new FinancialPinService(db,cfg,new ConfiguredSmsSender(cfg,rate),rate);
   const payments=new PaymentService(db,ledger,new CommissionService(db,ledger),inventory,provider,cfg,rate);
   const outgoing=new DisbursementService(db,ledger,pin,outProvider,cfg,rate);
   const poller=new ReconciliationPoller(db,provider.name,payments,outgoing);
   const poll=()=>{if(pollRunning)return;pollRunning=poller.sweep().then(r=>{if(r.errors)console.error('Reconciliation status checks failed:',r.errors);}).catch(()=>console.error('Reconciliation sweep failed')).finally(()=>{pollRunning=undefined;});};
   pollTimer=setInterval(poll,60000);poll();
  }
  const heartbeatPath='/tmp/kitunga-worker-heartbeat';
  let heartRunning:Promise<void>|undefined;
  let closing = false;
  const beat=()=>{if(closing||heartRunning)return;heartRunning=Promise.all([worker.waitUntilReady(),db.$queryRaw`SELECT 1`]).then(async()=>{if(!closing)await writeFile(heartbeatPath,String(Date.now()),{mode:0o600});}).catch(()=>console.error('Worker heartbeat failed')).finally(()=>{heartRunning=undefined;});};
  const heartbeatTimer=setInterval(beat,20000);
  const close = async () => { if (closing) return; closing = true; try { clearInterval(heartbeatTimer);await unlink(heartbeatPath).catch(()=>undefined);clearInterval(timer);clearInterval(mediaTimer);clearInterval(trackingTimer);clearInterval(gpsAlertsTimer);clearInterval(stationaryTimer);clearInterval(delayTimer);if(pollTimer)clearInterval(pollTimer);await pollRunning;pollRedis?.onModuleDestroy();await trackingRunning;await gpsAlertsRunning;await stationaryRunning;await delaysRunning; await running;await mediaRunning;storage.onModuleDestroy(); await worker.close(); await db.$disconnect(); } catch { process.exitCode = 1; } };
  process.once('SIGTERM', () => void close());
  process.once('SIGINT', () => void close());
  await worker.waitUntilReady();
  beat();
  console.log('Kitunga infrastructure worker ready');
}
void main().catch(() => { console.error('Worker startup failed'); process.exit(1); });
