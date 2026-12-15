import { PartnersService } from './partners.service';
import type { PrismaService } from '../../database/prisma.service';
describe('Farmer professional profile service',()=>{
 const dto={firstName:'Jean',lastName:'Kabongo',farmName:'Ferme',pickupCity:'Kinshasa',commune:'Nsele',address:'Avenue A'};
 const id='farmer',identity={firstName:dto.firstName,lastName:dto.lastName,farmName:dto.farmName};
 function fixture(){
  const account={id,phone:'+243812345678',active:true,role:'FARMER',createdAt:new Date(),farmerIdentity:identity,partnerProfiles:[]};
  const tx={$queryRaw:jest.fn().mockResolvedValue([]),user:{findUnique:jest.fn().mockResolvedValue(account),findFirst:jest.fn().mockResolvedValue(account)},partnerProfile:{findUnique:jest.fn().mockResolvedValue(null),upsert:jest.fn().mockResolvedValue({revision:1})},farmerIdentity:{upsert:jest.fn()},payoutChallenge:{deleteMany:jest.fn()},payoutDestination:{updateMany:jest.fn()},financialAuthorization:{deleteMany:jest.fn()},accessAudit:{create:jest.fn()},kycRequest:{findFirst:jest.fn().mockResolvedValue(null),updateMany:jest.fn()}};
  const db={...tx,$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  return {tx,svc:new PartnersService(db as unknown as PrismaService)};
 }
 it('reads a newly enrolled Farmer without forcing an invented professional profile',async()=>{const {svc}=fixture();const p=await svc.get(id,'FARMER');expect(p.firstName).toBe('Jean');expect(p).toMatchObject({professionalProfileCompleted:false,kyc:{status:'NOT_SUBMITTED',payoutVerified:false},pickup:{city:null,hasCoordinates:false}});});
 it('creates the location without overwriting the payout destination and synchronizes identity',async()=>{const {svc,tx}=fixture();await svc.save(id,'FARMER',dto);const args=tx.partnerProfile.upsert.mock.calls[0][0];expect(args.create).toMatchObject({userId:id,role:'FARMER',latitude:null,longitude:null});expect(args.update).not.toHaveProperty('payoutPhone');expect(args.update).not.toHaveProperty('payoutOperator');expect(tx.farmerIdentity.upsert).toHaveBeenCalledWith({where:{userId:id},create:{userId:id,...identity},update:identity});expect(tx.kycRequest.updateMany).toHaveBeenCalledWith({where:{userId:id,role:'FARMER',status:'PENDING'},data:{status:'SUPERSEDED'}});});
 it('rejects a partial coordinate pair before writing',async()=>{const {svc,tx}=fixture();await expect(svc.save(id,'FARMER',{...dto,latitude:1})).rejects.toThrow('Fournir les deux coordonnées');expect(tx.partnerProfile.upsert).not.toHaveBeenCalled();});
 it('rejects another role and missing profiles in the internal pickup snapshot',async()=>{const {svc,tx}=fixture();await expect(svc.pickupSnapshotInTransaction(tx as never,id)).rejects.toThrow('Profil professionnel absent');tx.user.findUnique.mockResolvedValue({role:'RIDER',active:true});await expect(svc.save(id,'FARMER',dto)).rejects.toThrow();expect(tx.partnerProfile.upsert).not.toHaveBeenCalled();});
});
