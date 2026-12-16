import { Inject,Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ENV } from '../../config/config.module';
import type { Environment } from '../../config/environment';
import { RedisService } from '../../database/redis.service';
import { parseOsrm,type GeoPoint } from './tracking.policy';
@Injectable()
export class RoutingService{
 constructor(@Inject(ENV) private readonly env:Environment,private readonly redis:RedisService){}
 async route(key:string,from:GeoPoint,to:GeoPoint){
  if(!this.env.routingOsrmUrl)return null;
  const cache='kitunga:route:'+createHash('sha256').update(key).digest('hex');
  try{const raw=await this.redis.client.get(cache);if(raw){const cached=JSON.parse(raw);const parsed=parseOsrm({code:'Ok',routes:[{distance:cached.roadDistanceMeters,duration:cached.durationSeconds}]});if(parsed&&typeof cached.calculatedAt==='string'&&Number.isFinite(Date.parse(cached.calculatedAt))&&Date.parse(cached.calculatedAt)<=Date.now()&&Date.now()-Date.parse(cached.calculatedAt)<=30000)return {...parsed,calculatedAt:cached.calculatedAt as string};}}catch{/* Redis is a cache, not authority */}
  try{
   // URL is fixed by trusted deployment config; never accepts a user-supplied host.
   const url=new URL(this.env.routingOsrmUrl.replace(/\/$/,'')+'/route/v1/driving/'+from.longitude+','+from.latitude+';'+to.longitude+','+to.latitude);
   url.searchParams.set('overview','false');url.searchParams.set('steps','false');url.searchParams.set('alternatives','false');
   const res=await fetch(url,{signal:AbortSignal.timeout(3000),redirect:'error',headers:{accept:'application/json'}});
   if(!res.ok||!res.body)return null;
   const reader=res.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();return null;}chunks.push(value);}
   const result=parseOsrm(JSON.parse(Buffer.concat(chunks).toString('utf8')));if(!result)return null;
   const route={...result,calculatedAt:new Date().toISOString()};
   try{await this.redis.client.set(cache,JSON.stringify(route),'EX',30);}catch{/* optional cache */}
   return route;
  }catch{return null;}
 }
}
