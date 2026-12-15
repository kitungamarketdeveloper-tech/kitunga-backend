export const BUSINESS_DOCUMENT_KINDS=['IDENTITY','BUSINESS_PROOF','OTHER'] as const;
export type BusinessDocumentKind=typeof BUSINESS_DOCUMENT_KINDS[number];
export type BusinessDocumentInput={kind:BusinessDocumentKind;mediaId:string};
export const BUSINESS_REQUIRED=['IDENTITY','BUSINESS_PROOF'] as const;
export function validBusinessDocuments(docs:BusinessDocumentInput[]){
 return docs.length>=2&&docs.length<=3&&new Set(docs.map(d=>d.kind)).size===docs.length&&new Set(docs.map(d=>d.mediaId)).size===docs.length&&docs.every(d=>BUSINESS_DOCUMENT_KINDS.includes(d.kind))&&BUSINESS_REQUIRED.every(k=>docs.some(d=>d.kind===k));
}
export function businessDocumentsApproved(docs:{kind:string;status:string}[]){
 return docs.length>=2&&BUSINESS_REQUIRED.every(k=>docs.some(d=>d.kind===k&&d.status==='APPROVED'))&&docs.every(d=>d.status==='APPROVED');
}
