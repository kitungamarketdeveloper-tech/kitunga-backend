import { trackingFresh,trackingView,validPoint,routingTarget,CUSTOMER_TRACKING_STATES } from './tracking.policy';
describe('Tracking policy',()=>{
 const now=new Date(),p={latitude:-4.321987,longitude:15.301234,accuracy:15,observedAt:now,receivedAt:now};
 it('does not present stale or invalid positions as live',()=>{expect(trackingFresh(p,now)).toBe(true);expect(trackingFresh({...p,observedAt:new Date(now.getTime()-61000)},now)).toBe(false);expect(trackingFresh({...p,receivedAt:new Date(now.getTime()+1000)},now)).toBe(false);expect(validPoint({latitude:91,longitude:15})).toBe(false);});
 it('rounds only the customer position and hides declared precision',()=>{expect(trackingView(p,true)).toMatchObject({latitude:-4.322,longitude:15.301,accuracy:null,approximate:true});expect(trackingView(p,false)).toMatchObject({latitude:p.latitude,longitude:p.longitude,accuracy:15,approximate:false});});
 it('restricts customer tracking to delivery and does not estimate after arrival',()=>{expect(CUSTOMER_TRACKING_STATES).toEqual(['IN_TRANSIT','AWAITING_OTP']);expect(routingTarget('EN_ROUTE_PICKUP')).toBe('PICKUP');expect(routingTarget('IN_TRANSIT')).toBe('DELIVERY');expect(routingTarget('AWAITING_OTP')).toBeNull();});
});
