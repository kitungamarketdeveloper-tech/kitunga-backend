import { RoutingService } from './routing.service';
import type { Environment } from '../../config/environment';
import type { RedisService } from '../../database/redis.service';
describe('Routing adapter',()=>{
 const from={latitude:-4.3,longitude:15.3},to={latitude:-4.4,longitude:15.4};
 function fixture(url?:string){const cache={client:{get:jest.fn().mockResolvedValue(null),set:jest.fn().mockResolvedValue('OK')}};return {cache,svc:new RoutingService({routingOsrmUrl:url} as Environment,cache as unknown as RedisService)};}
 afterEach(()=>jest.restoreAllMocks());
 it('does not request a route when disabled',async()=>{const fetcher=jest.spyOn(global,'fetch');expect(await fixture().svc.route('key',from,to)).toBeNull();expect(fetcher).not.toHaveBeenCalled();});
 it('uses longitude first, a configured host, no redirect and a short cache',async()=>{const {svc,cache}=fixture('http://osrm:5000');const fetcher=jest.spyOn(global,'fetch').mockResolvedValue(new Response(JSON.stringify({code:'Ok',routes:[{distance:2000,duration:400}]})));expect(await svc.route('key',from,to)).toMatchObject({roadDistanceMeters:2000,durationSeconds:400});const [url,options]=fetcher.mock.calls[0];expect(String(url)).toContain('http://osrm:5000/route/v1/driving/15.3,-4.3;15.4,-4.4');expect(options?.redirect).toBe('error');expect(cache.client.set).toHaveBeenCalledWith(expect.any(String),expect.any(String),'EX',30);});
 it('returns null when routing fails rather than fabricating an ETA',async()=>{jest.spyOn(global,'fetch').mockRejectedValue(new Error('offline'));expect(await fixture('http://osrm:5000').svc.route('key',from,to)).toBeNull();});
});
