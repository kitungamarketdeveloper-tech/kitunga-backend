import { OnGatewayConnection,OnGatewayDisconnect,WebSocketGateway } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Socket } from 'socket.io';
import type { IncomingMessage } from 'node:http';
import { AuthRateLimit } from '../auth/rate-limit.service';
import { TrackingService,type TrackingScope } from './tracking.service';
type Subscription={timer:ReturnType<typeof setInterval>;busy:boolean;id:string;scope:TrackingScope;fleet?:boolean};
@WebSocketGateway({namespace:'/tracking',transports:['websocket'],maxHttpBufferSize:4096,allowRequest:(req:IncomingMessage,cb:(err:string|null,success:boolean)=>void)=>{
 const origin=req.headers.origin;const allowed=(process.env.CORS_ORIGINS??'').split(',').map(v=>v.trim());
 cb(null,!origin||allowed.includes(origin));
}})
export class TrackingGateway implements OnGatewayConnection,OnGatewayDisconnect{
 private readonly subscriptions=new Map<string,Subscription>();
 private readonly sockets=new Set<string>();
 constructor(private readonly jwt:JwtService,private readonly svc:TrackingService,private readonly rate:AuthRateLimit){}
 private async principal(socket:Socket){
  const token=socket.handshake.auth?.token;
  if(typeof token!=='string'||token.length>4096)throw new Error('AUTH');
  const claims=await this.jwt.verifyAsync<{sub:string;sid:string}>(token);
  if(typeof claims.sub!=='string'||typeof claims.sid!=='string')throw new Error('AUTH');
  return this.svc.identity(claims.sub,claims.sid);
 }
 async handleConnection(socket:Socket){
  if(this.sockets.size>=500){socket.disconnect(true);return;}
  this.sockets.add(socket.id);
  try{
   const i=await this.principal(socket);
   await this.rate.check('tracking-socket-connect',i.userId,12,60);
   if(!['CUSTOMER','RIDER','ADMIN'].includes(i.role))throw new Error('ROLE');
   if(!socket.connected)return;
   socket.on('subscribe',async(payload:unknown)=>{
    try{
     if(!payload||typeof payload!=='object'||!('id' in payload)||typeof payload.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.id))throw new Error('INPUT');
     const actor=await this.principal(socket);await this.rate.check('tracking-subscribe',actor.userId,12,60);
     if(!socket.connected)return;
     const scope=actor.role as TrackingScope,id=payload.id;
     this.clear(socket.id);
     const sub:Subscription={id,scope,busy:false,timer:setInterval(()=>void this.tick(socket),10000)};
     this.subscriptions.set(socket.id,sub);
     await this.tick(socket,true);
    }catch{socket.emit('tracking:error',{code:'UNAVAILABLE'});this.clear(socket.id);socket.disconnect(true);}
   });
   socket.on('subscribe:fleet',async()=>{
    try{
     const actor=await this.principal(socket);
     if(actor.role!=='ADMIN')throw new Error('ROLE');
     await this.rate.check('tracking-subscribe',actor.userId,12,60);
     if(!socket.connected)return;
     this.clear(socket.id);
     const sub:Subscription={id:'',scope:'ADMIN',fleet:true,busy:false,timer:setInterval(()=>void this.tick(socket),10000)};
     this.subscriptions.set(socket.id,sub);
     await this.tick(socket,true);
    }catch{socket.emit('tracking:error',{code:'UNAVAILABLE'});this.clear(socket.id);socket.disconnect(true);}
   });
   socket.on('unsubscribe',()=>this.clear(socket.id));
   socket.emit('tracking:ready',{intervalMs:10000});
  }catch{socket.disconnect(true);}
 }
 private async tick(socket:Socket,audit=false){
  const s=this.subscriptions.get(socket.id);if(!s||s.busy||!socket.connected)return;s.busy=true;
  try{
   const i=await this.principal(socket);
   const payload=s.fleet?await this.svc.fleet(i,undefined,audit):await this.svc.snapshot(i,s.id,s.scope,false,audit);
   if(socket.connected&&this.subscriptions.get(socket.id)===s)socket.emit(s.fleet?'tracking:fleet': 'tracking:update',payload);
  }catch{if(this.subscriptions.get(socket.id)===s){socket.emit('tracking:error',{code:'UNAVAILABLE'});this.clear(socket.id);socket.disconnect(true);}}
  finally{s.busy=false;}
 }
 private clear(id:string){const s=this.subscriptions.get(id);if(s)clearInterval(s.timer);this.subscriptions.delete(id);}
 handleDisconnect(socket:Socket){this.clear(socket.id);this.sockets.delete(socket.id);}
}
