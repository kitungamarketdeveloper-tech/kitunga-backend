import { calculateCommission,validCommission,walletAmounts } from './wallet.policy';
describe('Wallet and commission policy',()=>{
 it('calculates fixed and proportional fees exactly in minor units',()=>{expect(calculateCommission(10000n,{fixedFee:100n,rateBps:500})).toEqual({gross:10000n,commission:600n,net:9400n});});
 it('rounds half up once per farmer order',()=>{expect(calculateCommission(101n,{fixedFee:0n,rateBps:5000}).commission).toBe(51n);expect(calculateCommission(99n,{fixedFee:0n,rateBps:100}).commission).toBe(1n);});
 it('permits explicit zero but rejects overcharging or invalid basis points',()=>{expect(calculateCommission(100n,{fixedFee:0n,rateBps:0}).net).toBe(100n);expect(()=>calculateCommission(100n,{fixedFee:101n,rateBps:0})).toThrow('COMMISSION_EXCEEDS_GROSS');expect(validCommission({fixedFee:0n,rateBps:10001})).toBe(false);});
 it('keeps four distinct ledger buckets and sums exact balances',()=>{expect(walletAmounts([{kind:'FARMER_AVAILABLE',balance:500n},{kind:'FARMER_ESCROW',balance:200n},{kind:'FARMER_PAYOUT_PENDING',balance:100n},{kind:'FARMER_DISPUTED',balance:50n},{kind:'CUSTOMER_ESCROW',balance:900n}])).toEqual({available:'500',escrow:'200',withdrawalPending:'100',disputed:'50',total:'850'});expect(walletAmounts([]).total).toBe('0');});
});
