import { businessComplete,businessChanged,mergeBusiness,businessView,eligibleB2B,reviewDecision } from './business.policy';
import { CustomerProfileDto } from './customers.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Business eligibility',()=>{
 const p={businessName:'Grossiste',businessType:'WHOLESALER',businessRepresentative:'Jean',businessAddress:'Kinshasa',businessNif:null,businessRccm:null,businessRevision:2};
 const r={businessName:p.businessName,businessType:p.businessType,revision:2,requestId:'request',status:'PENDING',approved:false,submittedAt:new Date(),reviewedAt:null,reason:null};
 it('requires a declared establishment and representative/address before submission',()=>{expect(businessComplete(p)).toBe(true);expect(businessComplete({...p,businessRepresentative:null})).toBe(false);expect(businessView(p,null).status).toBe('DRAFT');});
 it('preserves optional details and clears them when the declaration is removed',()=>{expect(mergeBusiness(p.businessName,p.businessType,{},p)).toEqual({businessName:p.businessName,businessType:p.businessType,businessRepresentative:'Jean',businessAddress:'Kinshasa',businessNif:null,businessRccm:null});expect(mergeBusiness(null,null,{},p).businessAddress).toBeNull();expect(()=>mergeBusiness(null,null,{businessNif:'x'},p)).toThrow();});
 it('detects changes even to optional business details',()=>{const a=mergeBusiness(p.businessName,p.businessType,{},p);expect(businessChanged(a,{...a,businessNif:'123'})).toBe(true);expect(businessChanged(a,{...a})).toBe(false);});
 it('does not allow draft, pending, rejected or revoked purchases at B2B prices',()=>{expect(eligibleB2B(p,null)).toBe(false);for(const status of ['PENDING','REJECTED','REVOKED'])expect(eligibleB2B(p,{...r,status})).toBe(false);expect(eligibleB2B(p,{...r,status:'APPROVED',approved:true})).toBe(true);});
 it('rejects stale reviews after a profile revision or a resubmission',()=>{expect(()=>reviewDecision({...p,businessRevision:3},r,'request',true)).toThrow();expect(()=>reviewDecision(p,r,'older',true)).toThrow();expect(eligibleB2B({...p,businessRevision:3},{...r,status:'APPROVED',approved:true})).toBe(false);});
 it('enforces the allowed review transitions',()=>{expect(reviewDecision(p,r,'request',true)).toBe('APPROVED');expect(reviewDecision(p,r,'request',false)).toBe('REJECTED');expect(reviewDecision(p,{...r,status:'APPROVED',approved:true},'request',false)).toBe('REVOKED');expect(()=>reviewDecision(p,{...r,status:'REJECTED'},'request',true)).toThrow();});
 it('accepts wholesalers without making tax or registration identifiers mandatory',async()=>{expect(await validate(plainToInstance(CustomerProfileDto,{businessName:'Grossiste',businessType:'WHOLESALER',businessRepresentative:'Jean',businessAddress:'Kinshasa'}))).toHaveLength(0);});
});
