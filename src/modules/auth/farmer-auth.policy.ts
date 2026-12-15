export const FARMER_PURPOSES=['ENROLL','RECOVERY'] as const;
export type FarmerPurpose=typeof FARMER_PURPOSES[number];
export function farmerAccount<T extends {role:string;active:boolean}>(user:T|null|undefined):user is T {
 return !!user && user.active && user.role==='FARMER';
}
export const farmerScopes=(phone:string,purpose:FarmerPurpose)=>({
 otp:'farmer:'+purpose+':otp:'+phone,ticket:'farmer:'+purpose+':ticket:'+phone
});
export const farmerPasswordScope=(userId:string)=>'farmer:password:'+userId;
export function farmerEligible(purpose:FarmerPurpose,user:{role:string;active:boolean}|null):boolean {
 return purpose==='ENROLL'?!user:farmerAccount(user);
}
export function farmerChallengeOwner(purpose:FarmerPurpose,userId:string|null,actualId:string|null):boolean{
 return purpose==='ENROLL'?userId===null&&actualId===null:!!actualId&&userId===actualId;
}
