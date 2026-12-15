export const MAX_STOCK=2_000_000_000;
export type Balance={physical:number;reserved:number};
export function nextBalance(balance:Balance,physicalDelta:number,reservedDelta:number):Balance {
 const physical=balance.physical+physicalDelta,reserved=balance.reserved+reservedDelta;
 if(!Number.isSafeInteger(physicalDelta)||!Number.isSafeInteger(reservedDelta)||!Number.isSafeInteger(physical)||!Number.isSafeInteger(reserved)||physical<0||physical>MAX_STOCK||reserved<0||reserved>physical)throw new Error('INVALID_STOCK_BALANCE');
 return {physical,reserved};
}
export function stockStatus(available:number,threshold:number){return available===0?'OUT_OF_STOCK':available<=threshold?'LOW':'AVAILABLE';}
