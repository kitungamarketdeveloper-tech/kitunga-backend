import type { PartnerRole } from './partner.policy';
export const KYC_POLICY_VERSION=2;
export const DOCUMENT_KINDS=['IDENTITY','FARM_ATTESTATION','FARM_PHOTO','RIDER_PHOTO','VEHICLE_DOCUMENT','OTHER'] as const;
export type DocumentKind=typeof DOCUMENT_KINDS[number];
export type DocumentInput={kind:DocumentKind;mediaId:string};
export function requirements(role:PartnerRole,vehicleType?:string|null){
 const required:DocumentKind[]=role==='FARMER'?['IDENTITY','FARM_ATTESTATION','FARM_PHOTO']:['IDENTITY','RIDER_PHOTO',...(['MOTORCYCLE','CAR'].includes(vehicleType??'')?['VEHICLE_DOCUMENT' as const]:[])];
 const optional:DocumentKind[]=role==='RIDER'&&!required.includes('VEHICLE_DOCUMENT')?['VEHICLE_DOCUMENT','OTHER']:['OTHER'];
 return {policyVersion:KYC_POLICY_VERSION,required,optional};
}
export function validateDocuments(role:PartnerRole,vehicleType:string|null,docs:DocumentInput[]){
 const rule=requirements(role,vehicleType);
 if(new Set(docs.map(d=>d.kind)).size!==docs.length||new Set(docs.map(d=>d.mediaId)).size!==docs.length)throw new Error('Pièces en double');
 if(docs.some(d=>![...rule.required,...rule.optional].includes(d.kind)))throw new Error('Type de pièce non autorisé');
 if(rule.required.some(k=>!docs.some(d=>d.kind===k)))throw new Error('Pièces obligatoires manquantes');
 return rule;
}
export function validDocumentMime(kind:string,mime:string){
 const image=['image/jpeg','image/png','image/webp'].includes(mime);
 return image||(!['FARM_PHOTO','RIDER_PHOTO'].includes(kind)&&mime==='application/pdf');
}
export function documentsApproved(required:readonly string[],documents:{kind:string;status:string;required:boolean}[]){
 return required.every(k=>documents.some(d=>d.kind===k&&d.required&&d.status==='APPROVED'))&&documents.length>0&&documents.every(d=>d.status==='APPROVED');
}
export function validReplacement(previous:{kind:string;mediaId:string;status:string}[],next:DocumentInput[]){
 return previous.filter(d=>d.status==='REJECTED').every(d=>!next.some(n=>n.mediaId===d.mediaId));
}
