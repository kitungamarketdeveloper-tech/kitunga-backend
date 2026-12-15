export function phoneChangeAllowed(role:string){return role==='CUSTOMER'||role==='FARMER';}
export function validCredential(role:string,value:string){
 if(role==='CUSTOMER')return /^\d{4}$/.test(value);
 if(!['FARMER','RIDER','ADMIN'].includes(role))return false;
 return value.length>=(role==='ADMIN'?12:8)&&value.length<=128;
}
export const phoneChangeScope=(id:string,side:'old'|'new',phone:string)=>'account:phone-change:'+id+':'+side+':'+phone;
type Pending={id:string;sessionId:string;oldPhone:string;newPhone:string;expiresAt:Date;lockedUntil:Date|null};
export function phoneChangeState(row:Pending,expected:{id:string;sessionId:string;oldPhone:string;newPhone:string},now:Date):'ok'|'invalid'|'locked'{
 if(row.id!==expected.id||row.sessionId!==expected.sessionId||row.oldPhone!==expected.oldPhone||row.newPhone!==expected.newPhone)return 'invalid';
 if(row.lockedUntil&&row.lockedUntil>now)return 'locked';
 return row.expiresAt>now?'ok':'invalid';
}
