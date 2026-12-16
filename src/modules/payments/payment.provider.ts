import { Inject,Injectable,ServiceUnavailableException } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Environment } from '../../config/environment';
import { validWebhook,type ProviderResult,type WebhookEnvelope } from './payment.policy';
export type PaymentRequest={id:string;currency:string;amount:string;operatorCode:string;payerPhone:string};
export abstract class PaymentProvider{
 abstract readonly name:string;
 abstract readonly enabled:boolean;
 abstract start(input:PaymentRequest):Promise<{providerReference?:string}>;
 abstract check(paymentId:string,providerReference:string|null):Promise<ProviderResult>;
 abstract verifyNotification(envelope:WebhookEnvelope,signature?:string):boolean;
}
// No simulated success endpoint. The local mock stays pending; tests inject
// a deterministic provider. Real adapters must implement authenticated status
// verification and native webhook validation before enabling live traffic.
@Injectable()
export class ConfiguredPaymentProvider extends PaymentProvider{
 readonly name:string;
 readonly enabled:boolean;
 constructor(@Inject(ENV) private readonly env:Environment){super();this.name=env.paymentProvider;this.enabled=env.paymentProvider==='mock'&&env.nodeEnv!=='production';}
 async start(input:PaymentRequest){if(!this.enabled)throw new ServiceUnavailableException('Paiements indisponibles');return {providerReference:'mock-'+input.id};}
 async check(paymentId:string,_providerReference:string|null):Promise<ProviderResult>{if(!this.enabled)throw new ServiceUnavailableException('Paiements indisponibles');return {state:'PENDING',paymentId};}
 verifyNotification(e:WebhookEnvelope,s?:string){return this.enabled&&validWebhook(this.env.paymentWebhookSecret,this.name,e,s);}
}
