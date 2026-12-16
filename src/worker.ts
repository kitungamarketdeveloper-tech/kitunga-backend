import 'dotenv/config';
import { Worker } from 'bullmq';
import { PrismaService } from './database/prisma.service';
import { StorageService } from './modules/media/storage.service';
import { MediaCleanupService } from './modules/media/media-cleanup.service';
import { CheckoutExpiryService } from './modules/orders/checkout-expiry.service';
import { InventoryService } from './modules/inventory/inventory.service';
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
  let closing = false;
  const close = async () => { if (closing) return; closing = true; try { clearInterval(timer);clearInterval(mediaTimer);clearInterval(trackingTimer);await trackingRunning; await running;await mediaRunning;storage.onModuleDestroy(); await worker.close(); await db.$disconnect(); } catch { process.exitCode = 1; } };
  process.once('SIGTERM', () => void close());
  process.once('SIGINT', () => void close());
  await worker.waitUntilReady();
  console.log('Kitunga infrastructure worker ready');
}
void main().catch(() => { console.error('Worker startup failed'); process.exit(1); });
