import { UsersService } from './users.service';
import type { PrismaService } from '../../database/prisma.service';
describe('Session revocation ownership',()=>{
 const identity={userId:'u',sessionId:'current',role:'FARMER',phone:'+243812345678'};
 function fixture(){
  const tx={$queryRaw:jest.fn().mockResolvedValue([]),user:{findUnique:jest.fn().mockResolvedValue({id:'u',active:true,role:'FARMER',phone:identity.phone})},
  session:{findUnique:jest.fn().mockResolvedValue({userId:'u',revokedAt:null,expiresAt:new Date(Date.now()+60000)}),findFirst:jest.fn().mockResolvedValue(null),updateMany:jest.fn().mockResolvedValue({count:1})},
  financialAuthorization:{deleteMany:jest.fn()},financialPinChallenge:{deleteMany:jest.fn()},phoneChange:{deleteMany:jest.fn()},accessAudit:{create:jest.fn()}};
  const db={$transaction:async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
  return {tx,svc:new UsersService(db as unknown as PrismaService)};
 }
 it('rejects another user session without revoking it',async()=>{const {tx,svc}=fixture();await expect(svc.revokeOwn(identity,'foreign')).rejects.toThrow('Session introuvable');expect(tx.session.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'foreign',userId:'u'}}));expect(tx.session.updateMany).not.toHaveBeenCalled();});
 it('rechecks the current session before any revocation',async()=>{const {tx,svc}=fixture();tx.session.findUnique.mockResolvedValue(null);await expect(svc.revokeOwn(identity,'other')).rejects.toThrow();expect(tx.session.updateMany).not.toHaveBeenCalled();});
 it('revokes only the selected owned session and associated authorizations',async()=>{const {tx,svc}=fixture();tx.session.findFirst.mockResolvedValue({id:'other',revokedAt:null});await svc.revokeOwn(identity,'other');expect(tx.session.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{id:'other',userId:'u',revokedAt:null}}));expect(tx.financialAuthorization.deleteMany).toHaveBeenCalledWith({where:{userId:'u',sessionId:'other',consumedAt:null}});});
 it('preserves the current session when revoking other sessions',async()=>{const {tx,svc}=fixture();await svc.revokeOwn(identity);expect(tx.session.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{userId:'u',id:{not:'current'},revokedAt:null}}));});
});
