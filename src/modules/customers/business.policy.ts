export const BUSINESS_TYPES=['HOTEL','RESTAURANT','CAFE','CATERING','WHOLESALER','RETAILER','INSTITUTION','OTHER'] as const;
export const BUSINESS_STATES=['NOT_DECLARED','DRAFT','PENDING','APPROVED','REJECTED','REVOKED'] as const;
export type BusinessFields={businessName:string|null;businessType:string|null;businessRepresentative:string|null;businessAddress:string|null;businessNif:string|null;businessRccm:string|null};
type Profile=BusinessFields&{businessRevision:number};
type Review={businessName:string;businessType:string;revision:number;requestId:string|null;status:string;approved:boolean;submittedAt:Date|null;reviewedAt:Date|null;reason:string|null};
const extraKeys=['businessRepresentative','businessAddress','businessNif','businessRccm'] as const;
export function mergeBusiness(name:string|null,type:string|null,input:Partial<BusinessFields>,previous:BusinessFields|null):BusinessFields{
 const result:BusinessFields={businessName:name,businessType:type,businessRepresentative:null,businessAddress:null,businessNif:null,businessRccm:null};
 if(!name||!type){if(extraKeys.some(k=>input[k]!=null))throw new Error('Organisation requise');return result;}
 for(const key of extraKeys)result[key]=input[key]===undefined?previous?.[key]??null:input[key]??null;
 return result;
}
export function businessChanged(previous:BusinessFields,next:BusinessFields){return (Object.keys(next) as (keyof BusinessFields)[]).some(k=>previous[k]!==next[k]);}
export function businessComplete(p:BusinessFields){return [p.businessName,p.businessType,p.businessRepresentative,p.businessAddress].every(v=>typeof v==='string'&&v.trim().length>0)&&BUSINESS_TYPES.includes(p.businessType as typeof BUSINESS_TYPES[number]);}
export function currentReview(p:Profile,r:Review|null){return !!r&&r.revision===p.businessRevision&&r.businessName===p.businessName&&r.businessType===p.businessType&&!!r.requestId;}
export function eligibleB2B(p:Profile,r:Review|null){return businessComplete(p)&&currentReview(p,r)&&r?.status==='APPROVED'&&r.approved;}
export function businessView(p:Profile,r:Review|null){
 const state=!p.businessName?'NOT_DECLARED':currentReview(p,r)?r!.status:'DRAFT';
 return {status:state,revision:p.businessRevision,complete:businessComplete(p),eligible:!!eligibleB2B(p,r),requestId:currentReview(p,r)?r!.requestId:null,submittedAt:currentReview(p,r)?r!.submittedAt:null,reviewedAt:currentReview(p,r)?r!.reviewedAt:null,reason:currentReview(p,r)?r!.reason:null};
}
export function reviewDecision(p:Profile,r:Review|null,requestId:string,approved:boolean){
 if(!r||!currentReview(p,r)||r.requestId!==requestId||!businessComplete(p))throw new Error('Dossier obsolète');
 if(r.status==='PENDING')return approved?'APPROVED':'REJECTED';
 if(r.status==='APPROVED'&&!approved)return 'REVOKED';
 throw new Error('Transition non autorisée');
}
