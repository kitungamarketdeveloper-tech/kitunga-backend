import { twilioConfig,sendTwilioOtp } from './sms.service';
const account='AC'+'a'.repeat(32),key='SK'+'b'.repeat(32),service='MG'+'c'.repeat(32);
const cfg=twilioConfig({TWILIO_ACCOUNT_SID:account,TWILIO_API_KEY_SID:key,TWILIO_API_KEY_SECRET:'test-secret',TWILIO_MESSAGING_SERVICE_SID:service});
describe('Twilio adapter',()=>{
 afterEach(()=>jest.restoreAllMocks());
 it('requires complete credentials and exactly one sender',()=>{
  expect(()=>twilioConfig({})).toThrow();
  expect(()=>twilioConfig({TWILIO_ACCOUNT_SID:account,TWILIO_AUTH_TOKEN:'test',TWILIO_MESSAGING_SERVICE_SID:service,TWILIO_FROM_NUMBER:'+12025550100'})).toThrow();
  expect(twilioConfig({TWILIO_ACCOUNT_SID:account,TWILIO_AUTH_TOKEN:'test',TWILIO_FROM_NUMBER:'+12025550100'}).username).toBe(account);
 });
 it('posts a form with Basic auth and a five-minute validity period',async()=>{
  const mock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({sid:'SMtest',status:'queued'}),{status:201}));
  await sendTwilioOtp(cfg,'+243812345678','0123');
  const [url,options]=mock.mock.calls[0],body=options?.body as URLSearchParams;
  expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/'+account+'/Messages.json');
  expect(options?.headers).toMatchObject({Authorization:'Basic '+Buffer.from(key+':test-secret').toString('base64')});
  expect(body.get('To')).toBe('+243812345678');expect(body.get('MessagingServiceSid')).toBe(service);expect(body.get('ValidityPeriod')).toBe('300');expect(body.get('Body')).toContain('0123');
 });
 it('distinguishes delivery codes from authentication codes',async()=>{
  const mock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({sid:'SMtest',status:'queued'}),{status:201}));
  await sendTwilioOtp(cfg,'+243812345678','0123','KTM00000001');
  const body=mock.mock.calls[0][1]?.body as URLSearchParams;
  expect(body.get('Body')).toContain('KTM00000001');expect(body.get('Body')).toContain('uniquement apres reception complete');
 });
 it('does not expose upstream errors or retry automatically',async()=>{
  const mock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response('secret upstream detail',{status:400}));
  await expect(sendTwilioOtp(cfg,'+243812345678','0123')).rejects.toThrow('Envoi SMS indisponible');expect(mock).toHaveBeenCalledTimes(1);
 });
});
