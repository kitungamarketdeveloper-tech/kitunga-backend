import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { can,type Permission } from '../roles/permissions';
import type { AuthRequest } from '../auth/auth.guard';
import { compareLine,normalizeStatement,type LocalMovement,type StatementLine } from './reconciliation.policy';
import type { ReconciliationQuery,StatementDto } from './reconciliation.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
type Finding={code:string;direction:string;subjectKey:string;evidence:Prisma.InputJsonObject};
type MovementRow={id:string;currency:string;amount:bigint;state:string;providerReference:string|null;confirmedAt:Date|null;ledgerMatches:boolean;direction:string};
@Injectable()
export class ReconciliationService{
 constructor(private readonly db:PrismaService,private readonly ledger:LedgerService){}
 private async principal(tx:Tx,i:Identity,p:Permission){
  if(i.role!=='ADMIN')throw new ForbiddenException();
  const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
  if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!=='ADMIN'||!s.mfaVerifiedAt||s.user.phone!==i.phone)throw new UnauthorizedException();
  if(!can(s.user,p))throw new ForbiddenException();
 }
 // Read-only report. A statement is evidence, never authority to capture or transfer funds.
 async importStatement(i:Identity,d:StatementDto){
  let s;try{s=normalizeStatement(d);}catch{throw new BadRequestException('Relevé invalide, doublon ou période hors limites');}
  return this.db.$transaction(async tx=>{
   await this.ledger.lockInTransaction(tx);await this.principal(tx,i,'reconciliation.import');
   const old=await tx.reconciliationRun.findUnique({where:{provider_currency_sourceReference:{provider:s.provider,currency:s.currency,sourceReference:s.sourceReference}}});
   if(old){if(old.payloadHash!==s.payloadHash)throw new ConflictException('Référence de relevé déjà utilisée');return {...old,replayed:true};}
   const start=new Date(s.periodStart),end=new Date(s.periodEnd),refsIn=s.lines.filter(l=>l.direction==='IN').map(l=>l.providerReference),refsOut=s.lines.filter(l=>l.direction==='OUT').map(l=>l.providerReference);
   // Exact posted journal content, including clearing-side amount, currency and domain source.
   const rows=await tx.$queryRaw<MovementRow[]>`
    SELECT p.id,p.currency,p.amount,p.state,p."providerReference",p."capturedAt" AS "confirmedAt",'IN'::text AS direction,
     COALESCE(escrow_exact_journal(p."journalId",'PAYMENT_CAPTURE',p.id,p.currency,jsonb_build_array(jsonb_build_array('PSP_CLEARING','PLATFORM','DEBIT',p.amount::text),jsonb_build_array('CUSTOMER_ESCROW',p."checkoutId",'CREDIT',p.amount::text))),false) AS "ledgerMatches"
    FROM payment_intents p WHERE p.provider=${s.provider} AND (p."providerReference"=ANY(${refsIn}::text[]) OR (${s.complete} AND p.currency=${s.currency} AND p.state IN ('CAPTURED','CAPTURED_REVIEW') AND p."capturedAt">=${start} AND p."capturedAt"<${end}))
    UNION ALL
    SELECT x.id,x.currency,x.net AS amount,x.state,x."providerReference",x."settledAt" AS "confirmedAt",'OUT'::text AS direction,
     COALESCE(escrow_exact_journal(x."finalJournalId",CASE WHEN x.kind='WITHDRAWAL' THEN 'FARMER_PAYOUT_SETTLE' ELSE 'REFUND' END,x.id,x.currency,
      jsonb_build_array(jsonb_build_array(CASE WHEN x.kind='WITHDRAWAL' THEN 'FARMER_PAYOUT_PENDING' ELSE 'CUSTOMER_REFUND_PENDING' END,CASE WHEN x.kind='WITHDRAWAL' THEN x."ownerId" ELSE p."checkoutId" END,'DEBIT',x.gross::text),jsonb_build_array('PSP_CLEARING','PLATFORM','CREDIT',x.net::text),jsonb_build_array('PAYOUT_FEE_REVENUE','PLATFORM','CREDIT',x.fee::text))),false) AS "ledgerMatches"
    FROM disbursements x LEFT JOIN payment_intents p ON p.id=x."paymentId" WHERE x.provider=${s.provider} AND (x."providerReference"=ANY(${refsOut}::text[]) OR (${s.complete} AND x.currency=${s.currency} AND x.state='SUCCEEDED' AND x."settledAt">=${start} AND x."settledAt"<${end}))
    LIMIT 5001`;
   if(rows.length>5000)throw new ConflictException('Période trop volumineuse : fractionner le relevé');
   const map=new Map(rows.filter(r=>r.providerReference).map(r=>[r.direction+':'+r.providerReference,r]));
   const findings:Finding[]=[],seen=new Set<string>();let matched=0;
   const evidence=(r:LocalMovement|null,l?:StatementLine):Prisma.InputJsonObject=>({localId:r?.id??null,localState:r?.state??null,localCurrency:r?.currency??null,localAmount:r?.amount.toString()??null,localConfirmedAt:r?.confirmedAt?.toISOString()??null,ledgerMatches:r?.ledgerMatches??null,providerReference:l?.providerReference??r?.providerReference??null,statementAmount:l?.amount??null,statementMerchantId:l?.merchantId??null,statementOccurredAt:l?.occurredAt??null});
   for(const line of s.lines){
    const key=line.direction+':'+line.providerReference;seen.add(key);
    const local=map.get(key)??null;
    const codes=compareLine({...line,merchantId:line.merchantId??undefined},s.currency,local,start,end);
    if(!codes.length)matched++;
    for(const code of codes)findings.push({code,direction:line.direction,subjectKey:line.providerReference,evidence:evidence(local,{...line,merchantId:line.merchantId??undefined})});
   }
   if(s.complete)for(const local of rows){
    const confirmed=local.direction==='IN'?['CAPTURED','CAPTURED_REVIEW'].includes(local.state):local.state==='SUCCEEDED';
    if(confirmed&&local.currency===s.currency&&local.confirmedAt&&local.confirmedAt>=start&&local.confirmedAt<end&&!seen.has(local.direction+':'+local.providerReference))findings.push({code:'MISSING_FROM_STATEMENT',direction:local.direction,subjectKey:local.id,evidence:evidence(local)});
   }
   const sum=(direction:string)=>s.lines.filter(l=>l.direction===direction).reduce((n,l)=>n+BigInt(l.amount),0n).toString();
   const summary={statementCount:s.lines.length,matchedCount:matched,findingCount:findings.length,statementIn:sum('IN'),statementOut:sum('OUT')};
   const run=await tx.reconciliationRun.create({data:{provider:s.provider,currency:s.currency,periodStart:start,periodEnd:end,complete:s.complete,sourceReference:s.sourceReference,payloadHash:s.payloadHash,createdBy:i.userId,summary}});
   await tx.reconciliationLine.createMany({data:s.lines.map(l=>({...l,runId:run.id,amount:BigInt(l.amount),occurredAt:new Date(l.occurredAt)}))});
   await tx.reconciliationFinding.createMany({data:findings.map(x=>({...x,runId:run.id}))});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:run.id,action:'RECONCILIATION_IMPORTED',details:summary}});
   return {...run,replayed:false};
  },{timeout:30000});
 }
 async runs(i:Identity,q:ReconciliationQuery){
  return this.db.$transaction(async tx=>{await this.principal(tx,i,'reconciliation.read');const where={provider:q.provider,currency:q.currency};
   const [items,total]=await Promise.all([tx.reconciliationRun.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.reconciliationRun.count({where})]);return {items,total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async findings(i:Identity,q:ReconciliationQuery,runId?:string){
  return this.db.$transaction(async tx=>{await this.principal(tx,i,'reconciliation.read');if(runId&&!await tx.reconciliationRun.findUnique({where:{id:runId}}))throw new NotFoundException();
   const where:Prisma.ReconciliationFindingWhereInput={runId,run:{provider:q.provider,currency:q.currency},...(q.review==='OPEN'?{review:{is:null}}:q.review==='REVIEWED'?{review:{isNot:null}}:{})};
   const [items,total]=await Promise.all([tx.reconciliationFinding.findMany({where,include:{review:true},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.reconciliationFinding.count({where})]);return {items,total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async lines(i:Identity,id:string,q:ReconciliationQuery){
  return this.db.$transaction(async tx=>{await this.principal(tx,i,'reconciliation.read');if(!await tx.reconciliationRun.findUnique({where:{id}}))throw new NotFoundException();
   const where={runId:id};const [rows,total]=await Promise.all([tx.reconciliationLine.findMany({where,orderBy:[{occurredAt:'asc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.reconciliationLine.count({where})]);return {items:rows.map(x=>({...x,amount:x.amount.toString()})),total,page:q.page,limit:q.limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async review(i:Identity,id:string,raw:string){
  return this.db.$transaction(async tx=>{await this.ledger.lockInTransaction(tx);await this.principal(tx,i,'reconciliation.review');
   const note=raw.trim();if(note.length<5||note.length>500)throw new BadRequestException('Note invalide');
   const finding=await tx.reconciliationFinding.findUnique({where:{id},include:{review:true}});if(!finding)throw new NotFoundException();
   if(finding.review){if(finding.review.actorId===i.userId&&finding.review.note===note)return finding.review;throw new ConflictException('Anomalie déjà examinée');}
   const saved=await tx.reconciliationReview.create({data:{findingId:id,actorId:i.userId,note}});
   await tx.accessAudit.create({data:{actorId:i.userId,targetId:id,action:'RECONCILIATION_REVIEWED',details:{runId:finding.runId}}});return saved;
  });
 }
 // Live internal counters: read-only, never auto-adjusted.
 async controls(i:Identity){
  return this.db.$transaction(async tx=>{await this.principal(tx,i,'reconciliation.read');
   const counts=await tx.$queryRaw<{code:string;count:bigint}[]>`
    SELECT 'PAYMENT_UNCERTAIN' AS code,count(*) FROM payment_intents WHERE state IN ('INITIATING','PENDING','UNKNOWN') AND "createdAt"<CURRENT_TIMESTAMP-INTERVAL '15 minutes'
    UNION ALL SELECT 'DISBURSEMENT_UNCERTAIN',count(*) FROM disbursements WHERE state IN ('INITIATING','PENDING','UNKNOWN') AND "dispatchedAt"<CURRENT_TIMESTAMP-INTERVAL '15 minutes'
    UNION ALL SELECT 'LATE_CAPTURE_UNREFUNDED',count(*) FROM payment_intents p WHERE p.state='CAPTURED_REVIEW' AND NOT EXISTS(SELECT 1 FROM disbursements d WHERE d."paymentId"=p.id AND d.state='SUCCEEDED')
    UNION ALL SELECT 'PAYMENT_MISMATCH_OBSERVATIONS',count(*) FROM payment_observations WHERE disposition='MISMATCH' OR (disposition='TERMINAL_IGNORED' AND "providerState" IN ('SUCCESS','FAILED'))
    UNION ALL SELECT 'DISBURSEMENT_MISMATCH_OBSERVATIONS',count(*) FROM disbursement_observations WHERE disposition IN ('MISMATCH','CONTRADICTION')
    UNION ALL SELECT 'ORPHAN_CAPTURE_JOURNALS',count(*) FROM ledger_journals j WHERE j."sourceType"='PAYMENT_CAPTURE' AND NOT EXISTS(SELECT 1 FROM payment_intents p WHERE p."journalId"=j.id)
    UNION ALL SELECT 'LEDGER_PROJECTION_MISMATCH',count(*) FROM ledger_accounts a LEFT JOIN (SELECT e."accountId",sum(e.amount) FILTER(WHERE e.side='DEBIT') AS debit,sum(e.amount) FILTER(WHERE e.side='CREDIT') AS credit FROM ledger_entries e JOIN ledger_journals j ON j.id=e."journalId" AND j.state='POSTED' GROUP BY e."accountId") t ON t."accountId"=a.id WHERE a."debitTotal"<>COALESCE(t.debit,0) OR a."creditTotal"<>COALESCE(t.credit,0)`;
   return {asOf:new Date(),controls:counts.map(r=>({code:r.code,count:r.count.toString()}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
}
