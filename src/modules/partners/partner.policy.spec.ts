import { effectiveKyc, isPartner, validReview } from './partner.policy';
describe('Partner KYC policies',()=>{
 it('recognizes only partner roles',()=>{expect(isPartner('FARMER')).toBe(true);expect(isPartner('RIDER')).toBe(true);expect(isPartner('ADMIN')).toBe(false);});
 it('invalidates approvals of earlier profile revisions',()=>expect(effectiveKyc(2,{revision:1,status:'APPROVED',payoutVerified:true})).toEqual({status:'NOT_SUBMITTED',payoutVerified:false}));
 it('does not enable payout for pending requests',()=>expect(effectiveKyc(1,{revision:1,status:'PENDING',payoutVerified:true}).payoutVerified).toBe(false));
 it('recognizes current verified approval',()=>expect(effectiveKyc(1,{revision:1,status:'APPROVED',payoutVerified:true}).payoutVerified).toBe(true));
 it('rejects contradictory review flags',()=>{expect(validReview('RIDER','APPROVED',true)).toBe(false);expect(validReview('FARMER','REJECTED',true)).toBe(false);});
 it('separates payout attestation from KYC and accepts a complement request',()=>{expect(validReview('FARMER','APPROVED',true)).toBe(false);expect(validReview('FARMER','CHANGES_REQUESTED',false)).toBe(true);});
 it('treats superseded requests as not submitted',()=>expect(effectiveKyc(1,{revision:1,status:'SUPERSEDED',payoutVerified:false}).status).toBe('NOT_SUBMITTED'));
});
