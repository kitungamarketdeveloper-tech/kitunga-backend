import { PrismaService } from '../../database/prisma.service';
type Poller={poll(id:string):Promise<unknown>};
type Claim={direction:'IN'|'OUT';subjectId:string};
// Claim before network I/O. Multiple workers cannot claim the same candidate
// within five minutes; stale leases naturally expire without resubmission.
export class ReconciliationPoller{
 constructor(private readonly db:PrismaService,private readonly provider:string,private readonly incoming:Poller,private readonly outgoing:Poller){}
 async claim():Promise<Claim[]>{
  return this.db.$transaction(async tx=>{
   const [lock]=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtextextended('kitunga:reconciliation-poll',0)) AS locked`;
   if(!lock?.locked)return [];
   const rows=await tx.$queryRaw<Claim[]>`
    WITH candidates AS (
     SELECT 'IN'::text AS direction,p.id AS "subjectId",p."createdAt" AS since FROM payment_intents p WHERE p.provider=${this.provider}
       AND p.state IN ('INITIATING','PENDING','UNKNOWN','FAILED') AND p."createdAt"<=CURRENT_TIMESTAMP-INTERVAL '2 minutes'
       AND (p.state<>'FAILED' OR p."createdAt">=CURRENT_TIMESTAMP-INTERVAL '7 days')
     UNION ALL
     SELECT 'OUT',d.id,d."dispatchedAt" FROM disbursements d WHERE d.provider=${this.provider}
       AND d.state IN ('INITIATING','PENDING','UNKNOWN','FAILED') AND d."dispatchedAt"<=CURRENT_TIMESTAMP-INTERVAL '2 minutes'
       AND (d.state<>'FAILED' OR d."dispatchedAt">=CURRENT_TIMESTAMP-INTERVAL '7 days')
    )
    SELECT c.direction,c."subjectId" FROM candidates c LEFT JOIN reconciliation_poll_claims q ON q.direction=c.direction AND q."subjectId"=c."subjectId"
    WHERE q."checkedAt" IS NULL OR q."checkedAt"<=CURRENT_TIMESTAMP-INTERVAL '5 minutes'
    ORDER BY q."checkedAt" NULLS FIRST,c.since,c.direction,c."subjectId" LIMIT 10`;
   for(const r of rows)await tx.reconciliationPollClaim.upsert({where:{direction_subjectId:r},create:{...r,checkedAt:new Date()},update:{checkedAt:new Date()}});
   return rows;
  });
 }
 async sweep(){
  const rows=await this.claim();let checked=0,errors=0;
  for(const r of rows){try{await (r.direction==='IN'?this.incoming:this.outgoing).poll(r.subjectId);checked++;}catch{errors++;}}
  return {claimed:rows.length,checked,errors};
 }
}
