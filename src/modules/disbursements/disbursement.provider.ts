import { Inject,Injectable,ServiceUnavailableException } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Environment } from '../../config/environment';
import type { ProviderResult } from '../payments/payment.policy';
export type DisbursementRequest={id:string;currency:string;amount:string}&({kind:'WITHDRAWAL';operatorCode:string;phone:string}|{kind:'REFUND';originalPaymentReference:string});
export abstract class DisbursementProvider{
 abstract readonly name:string;
 abstract readonly enabled:boolean;
 abstract start(input:DisbursementRequest):Promise<{providerReference?:string}>;
 abstract check(id:string,reference:string|null):Promise<ProviderResult>;
}
@Injectable()
export class ConfiguredDisbursementProvider extends DisbursementProvider{
 readonly name:string;
 readonly enabled:boolean;
 constructor(@Inject(ENV) env:Environment){super();this.name=env.paymentProvider;this.enabled=env.nodeEnv!=='production'&&env.paymentProvider==='mock';}
 async start(input:DisbursementRequest){if(!this.enabled)throw new ServiceUnavailableException('Décaissements désactivés');return {providerReference:'mock-out-'+input.id};}
 async check(id:string,_reference:string|null):Promise<ProviderResult>{if(!this.enabled)throw new ServiceUnavailableException('Décaissements désactivés');return {paymentId:id,state:'PENDING'};}
}
