import { Injectable,ServiceUnavailableException } from '@nestjs/common';
export function emailConfig(env:NodeJS.ProcessEnv){
 const provider=env.EMAIL_PROVIDER??'disabled',apiKey=env.RESEND_API_KEY??'',from=env.EMAIL_FROM??'';
 if(!['disabled','mock','resend'].includes(provider)||(env.NODE_ENV==='production'&&provider==='mock'))throw new Error('Invalid EMAIL_PROVIDER');
 if(provider==='resend'&&(!apiKey||!from))throw new Error('RESEND_API_KEY and EMAIL_FROM are required');
 return {provider,apiKey,from};
}
export abstract class EmailSender { abstract enabled():boolean; abstract sendCode(email:string,code:string,purpose:'ACTIVATION'|'RECOVERY'):Promise<void>; }
@Injectable()
export class ConfiguredEmailSender extends EmailSender {
 private readonly cfg=emailConfig(process.env);
 enabled(){return this.cfg.provider!=='disabled';}
 async sendCode(email:string,code:string,purpose:'ACTIVATION'|'RECOVERY'){
  if(this.cfg.provider==='mock')return;
  if(!this.enabled())throw new ServiceUnavailableException('Email non configuré');
  const subject=purpose==='ACTIVATION'?'Activation de votre compte Kitunga Admin':'Récupération de votre compte Kitunga Admin';
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+this.cfg.apiKey,'Content-Type':'application/json'},body:JSON.stringify({from:this.cfg.from,to:[email],subject,text:'Votre code de sécurité Kitunga : '+code+'. Valable 5 minutes. Ne le communiquez à personne.'}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new ServiceUnavailableException('Envoi email indisponible');
 }
}
