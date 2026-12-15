export const MAX_STOCK=2_000_000_000;
export type Balance={physical:number;reserved:number};
export function nextBalance(balance:Balance,physicalDelta:number,reservedDelta:number):Balance {
 const physical=balance.physical+physicalDelta,reserved=balance.reserved+reservedDelta;
 if(!Number.isSafeInteger(physicalDelta)||!Number.isSafeInteger(reservedDelta)||!Number.isSafeInteger(physical)||!Number.isSafeInteger(reserved)||physical<0||physical>MAX_STOCK||reserved<0||reserved>physical)throw new Error('INVALID_STOCK_BALANCE');
 return {physical,reserved};
}
export function stockStatus(available:number,threshold:number){return available===0?'OUT_OF_STOCK':available<=threshold?'LOW':'AVAILABLE';}

export type ReservationInput={productId:string;reference:string;quantity:number;expiresAt:Date};
export function orderedReservations(items:readonly ReservationInput[],now:Date){
 if(!items.length||items.length>50||new Set(items.map(i=>i.reference)).size!==items.length)throw new Error('INVALID_BATCH');
 if(items.some(i=>!i.productId||!i.reference.trim()||i.reference.length>200||!Number.isInteger(i.quantity)||i.quantity<=0||i.quantity>MAX_STOCK||!Number.isFinite(i.expiresAt.getTime())||i.expiresAt<=now))throw new Error('INVALID_RESERVATION');
 return [...items].sort((a,b)=>a.productId.localeCompare(b.productId)||a.reference.localeCompare(b.reference));
}
export function settlementTarget(action:'RELEASE'|'CONSUME'|'EXPIRE'){return action==='RELEASE'?'RELEASED':action==='CONSUME'?'CONSUMED':'EXPIRED';}
export function canSettle(status:string,expiresAt:Date,action:'RELEASE'|'CONSUME'|'EXPIRE',now:Date){
 if(status===settlementTarget(action))return 'REPLAY';
 if(status!=='ACTIVE'||(action==='CONSUME'&&expiresAt<=now)||(action==='EXPIRE'&&expiresAt>now))return 'CONFLICT';
 return 'APPLY';
}
