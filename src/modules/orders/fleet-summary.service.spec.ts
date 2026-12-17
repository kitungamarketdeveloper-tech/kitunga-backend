import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import { FleetSummaryService, summarizeFleet } from './fleet-summary.service';

describe('Fleet global summary', () => {
  const identity = { userId:'a', sessionId:'s', role:'ADMIN', phone:'+243812345678' };
  const rows = [
    { zone:'KIN',total:1100,live:1000,stale:50,missing:30,notExpected:20 },
    { zone:'KOL',total:300,live:200,stale:40,missing:50,notExpected:10 },
  ];

  function fixture() {
    const session = { userId:'a',revokedAt:null as Date|null,expiresAt:new Date(Date.now()+60_000),
      mfaVerifiedAt:new Date(),user:{active:true,role:'ADMIN',superAdmin:false,
        permissions:[{permission:'missions.read'},{permission:'riders.location.read'}]} };
    const tx = { session:{findUnique:jest.fn().mockResolvedValue(session)},
      $queryRaw:jest.fn().mockResolvedValue(rows),accessAudit:{create:jest.fn().mockResolvedValue({})} };
    const db = { $transaction:async(fn:(value:typeof tx)=>Promise<unknown>)=>fn(tx) };
    return {session,tx,service:new FleetSummaryService(db as unknown as PrismaService)};
  }

  it('sums every zone without applying fleet snapshot limits',async()=>{
    const {service,tx}=fixture();
    const result=await service.summary(identity);
    expect(result).toMatchObject({total:1400,live:1200,stale:90,missing:80,notExpected:30,attention:170,
      zones:[{zone:'KOL',attention:90},{zone:'KIN',attention:80}]});
    expect(result.asOf).toBeInstanceOf(Date);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.accessAudit.create).toHaveBeenCalledWith({data:{actorId:'a',targetId:'a',action:'MISSION_TRACKING_FLEET_SUMMARY_READ',details:{}}});
    expect(summarizeFleet([])).toEqual({total:0,live:0,stale:0,missing:0,notExpected:0,attention:0,zones:[]});
  });

  it('rejects insufficient rights or revoked session before querying aggregates',async()=>{
    const {service,tx,session}=fixture();
    session.user.permissions.pop();
    await expect(service.summary(identity)).rejects.toBeInstanceOf(ForbiddenException);
    session.revokedAt=new Date();
    await expect(service.summary(identity)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.accessAudit.create).not.toHaveBeenCalled();
  });
});
