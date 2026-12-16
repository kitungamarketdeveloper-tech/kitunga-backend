import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AUTH_CONFIG, type AuthConfig } from './auth.config';
import { AuthRateLimit } from './rate-limit.service';
export function twilioConfig(env:NodeJS.ProcessEnv){
 const accountSid=env.TWILIO_ACCOUNT_SID??'',authToken=env.TWILIO_AUTH_TOKEN??'',apiKey=env.TWILIO_API_KEY_SID??'',apiSecret=env.TWILIO_API_KEY_SECRET??'',service=env.TWILIO_MESSAGING_SERVICE_SID??'',from=env.TWILIO_FROM_NUMBER??'';
 if(!/^AC[0-9a-fA-F]{32}$/.test(accountSid))throw new Error('Invalid TWILIO_ACCOUNT_SID');
 if(apiKey||apiSecret){if(!/^SK[0-9a-fA-F]{32}$/.test(apiKey)||!apiSecret||authToken)throw new Error('Use exactly one complete Twilio credential pair');}
 else if(!authToken)throw new Error('Twilio credentials required');
 if(!!service===!!from|| (service&&!/^MG[0-9a-fA-F]{32}$/.test(service)) || (from&&!/^\+[1-9]\d{6,14}$/.test(from)))throw new Error('Configure one Twilio Messaging Service SID or sender number');
 return {accountSid,username:apiKey||accountSid,password:apiSecret||authToken,service,from};
}
export async function sendTwilioOtp(cfg:ReturnType<typeof twilioConfig>,phone:string,otp:string,deliveryReference?:string){
 if(!/^\+243[1-9]\d{8}$/.test(phone)||!/^\d{4}$/.test(otp))throw new ServiceUnavailableException('SMS invalide');
 const body=new URLSearchParams({To:phone,Body:deliveryReference?'Kitunga Market : code de remise '+otp+' pour '+deliveryReference+'. Valable 5 minutes. Communiquez-le au Rider uniquement apres reception complete des marchandises.':'Kitunga Market : votre code de verification est '+otp+'. Valable 5 minutes. Ne le communiquez a personne.',ValidityPeriod:'300'});
 if(cfg.service)body.set('MessagingServiceSid',cfg.service);else body.set('From',cfg.from);
 try{
  const res=await fetch('https://api.twilio.com/2010-04-01/Accounts/'+cfg.accountSid+'/Messages.json',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(cfg.username+':'+cfg.password).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw new Error('Twilio request rejected');
  const result=await res.json() as {sid?:string;status?:string};
  if(!result.sid||['failed','undelivered','canceled'].includes(result.status??''))throw new Error('Twilio message not accepted');
 }catch{throw new ServiceUnavailableException('Envoi SMS indisponible');}
}
export abstract class SmsSender { abstract sendOtp(phone: string, otp: string): Promise<void>; }
@Injectable()
export class ConfiguredSmsSender extends SmsSender {
 private readonly twilio:ReturnType<typeof twilioConfig>|null;
 constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig,private readonly limits:AuthRateLimit){super();this.twilio=config.sms==='twilio'?twilioConfig(process.env):null;}
 async sendOtp(phone:string,otp:string){
  if(this.config.sms==='mock')return;
  if(!this.twilio)throw new ServiceUnavailableException('SMS non configuré');
  // Shared abuse budget, including requests from different authentication paths.
  await this.limits.check('sms:destination',phone,6,300);
  await this.limits.check('sms:global','twilio',200,60);
  await sendTwilioOtp(this.twilio,phone,otp);
 }
}
