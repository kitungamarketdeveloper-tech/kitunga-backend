import { validBusinessDocuments,businessDocumentsApproved } from './business-documents.policy';
describe('B2B documentary eligibility',()=>{
 const docs=[{kind:'IDENTITY' as const,mediaId:'a'},{kind:'BUSINESS_PROOF' as const,mediaId:'b'}];
 it('requires distinct identity and business proof',()=>{expect(validBusinessDocuments(docs)).toBe(true);expect(validBusinessDocuments(docs.slice(0,1))).toBe(false);expect(validBusinessDocuments([...docs,{kind:'OTHER',mediaId:'b'}])).toBe(false);});
 it('requires approval of all submitted documents',()=>{expect(businessDocumentsApproved(docs.map(d=>({...d,status:'APPROVED'})))).toBe(true);expect(businessDocumentsApproved(docs.map(d=>({...d,status:'PENDING'})))).toBe(false);});
});
