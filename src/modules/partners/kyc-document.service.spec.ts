import { PartnersService } from './partners.service';
import type { PrismaService } from '../../database/prisma.service';
describe('KYC document service safeguards',()=>{
 const p={userId:'u',role:'FARMER',revision:2,firstName:'Jean',lastName:'K',farmName:'Ferme',pickupCity:'Kinshasa',commune:'Nsele',address:'A',latitude:null,longitude:null,vehicleType:null};
 const dto={documents:[{kind:'IDENTITY' as const,mediaId:'a'},{kind:'FARM_ATTESTATION' as const,mediaId:'b'},{kind:'FARM_PHOTO' as const,mediaId:'c'}]};
 function fixture(){
  const tx={$queryRaw:jest.fn().mockResolvedValue([]),user:{findUnique:jest.fn().mockImplementation(async ({where})=>where.id==='admin'?{role:'ADMIN',active:true,superAdmin:true,permissions:[]}:{role:'FARMER',active:true})},partnerProfile:{findUnique:jest.fn().mockResolvedValue(p)},media:{findMany:jest.fn().mockResolvedValue([])},kycRequest:{findFirst:jest.fn().mockResolvedValue(null),findUnique:jest.fn().mockResolvedValue({id:'r',userId:'u',role:'FARMER',revision:2,status:'PENDING',policyVersion:2}),create:jest.fn(),update:jest.fn()},kycDocument:{findFirst:jest.fn().mockResolvedValue(null),findMany:jest.fn().mockResolvedValue([]),count:jest.fn().mockResolvedValue(3),update:jest.fn()},accessAudit:{create:jest.fn()}};
  const db={...tx,$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  return {tx,svc:new PartnersService(db as unknown as PrismaService)};
 }
 it('rejects missing or foreign media before submission',async()=>{const {tx,svc}=fixture();await expect(svc.submit('u','FARMER',dto)).rejects.toThrow('Pièce KYC privée');expect(tx.kycRequest.create).not.toHaveBeenCalled();expect(tx.media.findMany).toHaveBeenCalledWith({where:{id:{in:['a','b','c']},ownerId:'u',purpose:'KYC',status:'READY'}});});
 it('prevents final approval when document verification is incomplete',async()=>{const {tx,svc}=fixture();await expect(svc.review('admin','r',{decision:'APPROVED',reason:'Contrôle réalisé'})).rejects.toThrow('Toutes les pièces');expect(tx.kycRequest.update).not.toHaveBeenCalled();});
 it('rejects cross-dossier document review',async()=>{const {tx,svc}=fixture();await expect(svc.reviewDocument('admin','r','foreign',{decision:'APPROVED',reason:'Contrôle réalisé'})).rejects.toThrow();expect(tx.kycDocument.findFirst).toHaveBeenCalledWith({where:{id:'foreign',requestId:'r',media:{ownerId:'u',purpose:'KYC',status:'READY'}}});expect(tx.kycDocument.update).not.toHaveBeenCalled();});
 it('rejects stale dossier before any document mutation',async()=>{const {tx,svc}=fixture();tx.kycRequest.findUnique.mockResolvedValue({id:'r',userId:'u',role:'FARMER',revision:1,status:'PENDING',policyVersion:2});await expect(svc.reviewDocument('admin','r','a',{decision:'APPROVED',reason:'Contrôle réalisé'})).rejects.toThrow('Dossier non révisable');expect(tx.kycDocument.update).not.toHaveBeenCalled();});
});
