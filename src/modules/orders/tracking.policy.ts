export const TRACKING_STATES=['EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP'];
export const CUSTOMER_TRACKING_STATES=['IN_TRANSIT','AWAITING_OTP'];
export type GeoPoint={latitude:number;longitude:number};
export type TrackingPoint=GeoPoint&{accuracy:number|null;observedAt:Date;receivedAt:Date};
export function validPoint(p:unknown):p is GeoPoint{
 if(!p||typeof p!=='object')return false;
 const x=p as GeoPoint;return typeof x.latitude==='number'&&typeof x.longitude==='number'&&Number.isFinite(x.latitude)&&Number.isFinite(x.longitude)&&Math.abs(x.latitude)<=90&&Math.abs(x.longitude)<=180;
}
export function trackingFresh(p:TrackingPoint,now:Date){
 return validPoint(p)&&p.receivedAt<=now&&now.getTime()-p.receivedAt.getTime()<=60000&&p.observedAt.getTime()<=now.getTime()+15000&&now.getTime()-p.observedAt.getTime()<=60000;
}
export function trackingView(p:TrackingPoint,customer:boolean){
 return {latitude:customer?Math.round(p.latitude*1000)/1000:p.latitude,longitude:customer?Math.round(p.longitude*1000)/1000:p.longitude,accuracy:customer?null:p.accuracy,observedAt:p.observedAt,receivedAt:p.receivedAt,approximate:customer};
}
export function routingTarget(status:string){return ['EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED'].includes(status)?'PICKUP':status==='IN_TRANSIT'?'DELIVERY':null;}
