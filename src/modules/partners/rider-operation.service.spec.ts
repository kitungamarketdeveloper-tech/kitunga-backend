import { RiderOperationService } from './rider-operation.service';
import type { PrismaService } from '../../database/prisma.service';
describe('Rider operational permissions',()=>{
 const identity={userId:'r',role:'RIDER',sessionId:'s',phone:'+243812345678'};
 function fixture(){
  const now=new Date(),p={firstName:'Jean',lastName:'K',commune:'Gombe',address:'A',latitude:0,longitude:0,vehicleType:'MOTORCYCLE',vehiclePlate:null,revision:2};
  const u={id:'r',role:'RIDER',active:true,phone:identity.phone,passwordHash:'hash',riderIdentity:{firstName:'Jean',lastName:'K',activatedAt:now},partnerProfiles:[p],riderOperation:{zone:'Gombe',available:false,currentMissionId:null,locationObservedAt:null,locationReceivedAt:null}};
  const tx={$queryRaw:jest.fn().mockResolvedValue([]),user:{findFirst:jest.fn().mockResolvedValue(u),findUnique:jest.fn().mockResolvedValue({role:'ADMIN',active:true,superAdmin:false,permissions:[{permission:'riders.read'}]})},session:{findUnique:jest.fn().mockResolvedValue({userId:'r',revokedAt:null,expiresAt:new Date(now.getTime()+60000)})},kycRequest:{findFirst:jest.fn().mockResolvedValue({revision:2,status:'APPROVED',payoutVerified:false,policyVersion:2})},riderOperation:{update:jest.fn(),upsert:jest.fn()},accessAudit:{create:jest.fn()}};
  const db={$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  return {tx,u,svc:new RiderOperationService(db as unknown as PrismaService)};
 }
 it('rejects location updates while off duty',async()=>{const {tx,svc}=fixture();await expect(svc.location(identity,{latitude:0,longitude:0,observedAt:new Date().toISOString()})).rejects.toThrow('Localisation désactivée hors service');expect(tx.riderOperation.update).not.toHaveBeenCalled();});
 it('does not expose precise location with a generic rider permission',async()=>{const {tx,svc}=fixture();await expect(svc.lastLocation('admin','r')).rejects.toThrow();expect(tx.user.findFirst).not.toHaveBeenCalled();});
 it('requires current KYC before going available',async()=>{const {tx,svc}=fixture();tx.kycRequest.findFirst.mockResolvedValue({revision:1,status:'APPROVED',payoutVerified:false});await expect(svc.setAvailable(identity,{available:true})).rejects.toThrow('Profil, KYC et zone');expect(tx.riderOperation.upsert).not.toHaveBeenCalled();});
 it('rejects a revoked session before mutation',async()=>{const {tx,svc}=fixture();tx.session.findUnique.mockResolvedValue(null);await expect(svc.setAvailable(identity,{available:true})).rejects.toThrow();expect(tx.riderOperation.upsert).not.toHaveBeenCalled();});
});
