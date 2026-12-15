export const PURPOSES = ['PROFILE','PRODUCT','KYC','CATEGORY','BANNER','OPERATOR_LOGO'] as const;
export type Purpose = typeof PURPOSES[number];
export const MAX_BYTES = 10 * 1024 * 1024;
export function allowedRole(role:string,purpose:Purpose):boolean {
 return (['CUSTOMER','FARMER','RIDER','ADMIN'].includes(role)&&purpose==='PROFILE')||(role==='ADMIN'&&['CATEGORY','BANNER','OPERATOR_LOGO'].includes(purpose))||(purpose==='PRODUCT'&&role==='FARMER')||(purpose==='KYC'&&['FARMER','RIDER','CUSTOMER'].includes(role));
}
export function detectMime(b:Buffer):string|null {
 if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
 if(b.length>=5&&b.toString('ascii',0,5)==='%PDF-')return 'application/pdf';
 return null;
}
export function validFile(purpose:Purpose,b:Buffer,declared:string):boolean {
 const mime=detectMime(b);return b.length>0&&b.length<=maxBytes(purpose)&&mime!==null&&mime===declared&&(mime!=='application/pdf'||purpose==='KYC');
}

export function maxBytes(purpose:Purpose){return ['PROFILE','OPERATOR_LOGO'].includes(purpose)?2*1024*1024:purpose==='KYC'?MAX_BYTES:5*1024*1024;}
export const MEDIA_QUOTA_BYTES=250*1024*1024;
export function cleanupEligible(status:string,updatedAt:Date,now:Date){
 return status==='DELETING'||(status==='PENDING'&&now.getTime()-updatedAt.getTime()>=3600000);
}
