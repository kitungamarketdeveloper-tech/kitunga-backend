import { MAX_AMOUNT } from '../pricing/pricing.policy';
export const WALLET_KINDS=['FARMER_AVAILABLE','FARMER_ESCROW','FARMER_PAYOUT_PENDING','FARMER_DISPUTED'] as const;
export type WalletKind=typeof WALLET_KINDS[number];
export type CommissionTerms={fixedFee:bigint;rateBps:number};
export function validCommission(t:CommissionTerms){return typeof t.fixedFee==='bigint'&&t.fixedFee>=0n&&t.fixedFee<=MAX_AMOUNT&&Number.isInteger(t.rateBps)&&t.rateBps>=0&&t.rateBps<=10000;}
export function calculateCommission(gross:bigint,t:CommissionTerms){
 if(!validCommission(t)||gross<=0n||gross>MAX_AMOUNT)throw new Error('INVALID_COMMISSION');
 const commission=t.fixedFee+(gross*BigInt(t.rateBps)+5000n)/10000n;
 if(commission>gross)throw new Error('COMMISSION_EXCEEDS_GROSS');
 return {gross,commission,net:gross-commission};
}
export function walletAmounts(rows:readonly {kind:string;balance:bigint}[]){
 const get=(kind:WalletKind)=>rows.filter(r=>r.kind===kind).reduce((a,r)=>a+r.balance,0n);
 const available=get('FARMER_AVAILABLE'),escrow=get('FARMER_ESCROW'),withdrawalPending=get('FARMER_PAYOUT_PENDING'),disputed=get('FARMER_DISPUTED');
 return {available:available.toString(),escrow:escrow.toString(),withdrawalPending:withdrawalPending.toString(),disputed:disputed.toString(),total:(available+escrow+withdrawalPending+disputed).toString()};
}
