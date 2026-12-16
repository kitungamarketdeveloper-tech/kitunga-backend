export const PREPARATION_ACTIONS=['START','READY','REPORT_ISSUE','RESUME'] as const;
export type PreparationAction=typeof PREPARATION_ACTIONS[number];
export const PREPARATION_STATES=['WAITING_PAYMENT','PENDING','PREPARING','READY','BLOCKED'] as const;
export function preparationStatus(paymentStatus:string,state?:{status:string}|null){
 return state?.status??(paymentStatus==='PAID_ESCROW'?'PENDING':'WAITING_PAYMENT');
}
export function nextPreparation(paymentStatus:string,status:string,action:PreparationAction,role:string,reason?:string|null){
 if(paymentStatus!=='PAID_ESCROW')throw new Error('PAYMENT_REQUIRED');
 if(action==='RESUME'?role!=='ADMIN':role!=='FARMER')throw new Error('ROLE_FORBIDDEN');
 if(action==='REPORT_ISSUE'||action==='RESUME'){
  if(!reason||reason.trim().length<5||reason.trim().length>500)throw new Error('REASON_REQUIRED');
 }else if(reason!=null)throw new Error('REASON_NOT_ALLOWED');
 if(action==='START'&&status==='PENDING')return 'PREPARING';
 if(action==='READY'&&status==='PREPARING')return 'READY';
 if(action==='REPORT_ISSUE'&&['PENDING','PREPARING','READY'].includes(status))return 'BLOCKED';
 if(action==='RESUME'&&status==='BLOCKED')return 'PREPARING';
 throw new Error('INVALID_TRANSITION');
}
export function preparationView(paymentStatus:string,state?:{status:string;revision:number;startedAt:Date|null;readyAt:Date|null;updatedAt:Date;reason:string|null}|null,internal=false){
 const status=preparationStatus(paymentStatus,state);
 return {status,revision:state?.revision??0,startedAt:state?.startedAt??null,readyAt:state?.readyAt??null,updatedAt:state?.updatedAt??null,
  preparationAllowed:paymentStatus==='PAID_ESCROW'&&['PENDING','PREPARING'].includes(status),
  assignmentAllowed:paymentStatus==='PAID_ESCROW'&&status==='READY',
  ...(internal?{reason:state?.reason??null}:{})};
}
