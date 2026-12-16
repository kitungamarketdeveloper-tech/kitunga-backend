import { BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma,type LedgerAccount } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { accountDefinition,naturalBalance,normalizeJournal,validCurrency,type AccountKind,type JournalInput } from './ledger.policy';
import type { LedgerAccountQuery,LedgerJournalQuery } from './ledger.dto';
type Tx=Prisma.TransactionClient;
const journalInclude={entries:{orderBy:{accountId:'asc' as const},include:{account:{select:{id:true,kind:true,currency:true,scopeKey:true,ownerId:true,checkoutId:true}}}},reversedBy:{select:{id:true,reference:true}}} satisfies Prisma.LedgerJournalInclude;
type Journal=Prisma.LedgerJournalGetPayload<{include:typeof journalInclude}>;
function journalView(j:Journal){const {payloadHash,entries,...rest}=j;return {...rest,entries:entries.map(e=>({...e,amount:e.amount.toString()}))};}
function accountView(a:LedgerAccount){const d=a.debitTotal.toFixed(0),c=a.creditTotal.toFixed(0);return {...a,debitTotal:d,creditTotal:c,balance:naturalBalance(a.normalSide,BigInt(d),BigInt(c)).toString()};}
@Injectable()
export class LedgerService{
 constructor(private readonly db:PrismaService){}
 // Internal financial callers must take this lock BEFORE domain-specific locks.
 async lockInTransaction(tx:Tx){await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('kitunga:access-admin',0))`;}
 async accountInTransaction(tx:Tx,kind:AccountKind,currency:string,scopeKey='PLATFORM'){
  await this.lockInTransaction(tx);
  if(!validCurrency(currency)||!scopeKey||scopeKey.trim()!==scopeKey)throw new BadRequestException('Compte ou devise invalide');
  let def;try{def=accountDefinition(kind);}catch{throw new BadRequestException('Type de compte invalide');}
  if((def.scope==='PLATFORM')!==(scopeKey==='PLATFORM'))throw new BadRequestException('Périmètre de compte invalide');
  const old=await tx.ledgerAccount.findUnique({where:{kind_currency_scopeKey:{kind,currency,scopeKey}}});
  if(old)return old;
  if(def.scope==='OWNER'){
   const user=await tx.user.findUnique({where:{id:scopeKey},select:{role:true}});
   if(user?.role!==(kind==='RIDER_PAYABLE'?'RIDER':'FARMER'))throw new ConflictException('Titulaire du compte incompatible');
  }
  if(def.scope==='CHECKOUT'){
   const checkout=await tx.checkout.findUnique({where:{id:scopeKey},select:{currency:true}});
   if(checkout?.currency!==currency)throw new ConflictException('Devise de commande incompatible');
  }
  return tx.ledgerAccount.create({data:{kind,currency,scopeKey,normalSide:def.normalSide,nonnegative:def.nonnegative,ownerId:def.scope==='OWNER'?scopeKey:null,checkoutId:def.scope==='CHECKOUT'?scopeKey:null}});
 }
 // Domain-specific services alone may call this after verifying the business event.
 // Never catch and swallow an error then commit a partial transaction.
 async postInTransaction(tx:Tx,input:JournalInput){
  await this.lockInTransaction(tx);
  let j;try{j=normalizeJournal(input);}catch{throw new BadRequestException('Écriture comptable invalide ou déséquilibrée');}
  const old=await tx.ledgerJournal.findUnique({where:{sourceType_sourceId_currency:{sourceType:j.sourceType,sourceId:j.sourceId,currency:j.currency}},include:journalInclude});
  if(old){
   if(old.payloadHash!==j.payloadHash||old.state!=='POSTED')throw new ConflictException('Référence comptable déjà utilisée');
   return {...journalView(old),replayed:true};
  }
  if(j.reversalOfId){
   const original=await tx.ledgerJournal.findUnique({where:{id:j.reversalOfId},include:journalInclude});
   if(!original||original.currency!==j.currency||original.sourceType==='REVERSAL'||original.state!=='POSTED'||original.reversedBy||original.entries.length!==j.entries.length||!j.entries.every(e=>original.entries.some(o=>o.accountId===e.accountId&&o.amount===e.amount&&o.side!==e.side)))throw new ConflictException('Contrepassation invalide');
  }
  const accounts=await tx.ledgerAccount.findMany({where:{id:{in:j.entries.map(e=>e.accountId)}}});
  const byId=new Map(accounts.map(a=>[a.id,a]));
  for(const e of j.entries){
   const a=byId.get(e.accountId);if(!a||a.currency!==j.currency)throw new ConflictException('Compte introuvable ou devise incompatible');
   const balance=naturalBalance(a.normalSide,BigInt(a.debitTotal.toFixed(0)),BigInt(a.creditTotal.toFixed(0)));
   if(a.nonnegative&&balance+(a.normalSide===e.side?e.amount:-e.amount)<0n)throw new ConflictException('Solde comptable insuffisant');
  }
  const [seq]=await tx.$queryRaw<{n:bigint}[]>`SELECT nextval('kitunga_ledger_reference_seq') AS n`;
  const row=await tx.ledgerJournal.create({data:{reference:'KTL'+seq.n.toString().padStart(10,'0'),currency:j.currency,sourceType:j.sourceType,sourceId:j.sourceId,memo:j.memo,payloadHash:j.payloadHash,reversalOfId:j.reversalOfId}});
  await tx.ledgerEntry.createMany({data:j.entries.map(e=>({journalId:row.id,...e}))});
  const posted=await tx.ledgerJournal.update({where:{id:row.id},data:{state:'POSTED',postedAt:new Date()},include:journalInclude});
  return {...journalView(posted),replayed:false};
 }
 async reverseInTransaction(tx:Tx,id:string,memo:string){
  await this.lockInTransaction(tx);
  const original=await tx.ledgerJournal.findUnique({where:{id},include:{entries:true}});
  if(!original||original.sourceType==='REVERSAL'||original.state!=='POSTED')throw new ConflictException('Écriture non contrepassable');
  return this.postInTransaction(tx,{currency:original.currency,sourceType:'REVERSAL',sourceId:id,reversalOfId:id,memo,entries:original.entries.map(e=>({accountId:e.accountId,side:e.side==='DEBIT'?'CREDIT':'DEBIT',amount:e.amount}))});
 }
 private async read<T>(i:AuthRequest['identity'],fn:(tx:Tx)=>Promise<T>){
  if(i.role!=='ADMIN')throw new ForbiddenException();
  return this.db.$transaction(async tx=>{
   const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
   if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.mfaVerifiedAt||!s.user.active||s.user.role!=='ADMIN')throw new UnauthorizedException();
   if(!can(s.user,'ledger.read'))throw new ForbiddenException();
   return fn(tx);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 accounts(i:AuthRequest['identity'],q:LedgerAccountQuery){
  return this.read(i,async tx=>{
   const where={currency:q.currency,kind:q.kind,ownerId:q.ownerId,checkoutId:q.checkoutId};
   const [rows,total]=await Promise.all([tx.ledgerAccount.findMany({where,orderBy:[{currency:'asc'},{kind:'asc'},{id:'asc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.ledgerAccount.count({where})]);
   return {items:rows.map(accountView),total,page:q.page,limit:q.limit};
  });
 }
 journals(i:AuthRequest['identity'],q:LedgerJournalQuery){
  return this.read(i,async tx=>{
   const where:Prisma.LedgerJournalWhereInput={state:'POSTED',currency:q.currency,sourceType:q.sourceType,sourceId:q.sourceId,...(q.accountId?{entries:{some:{accountId:q.accountId}}}:{})};
   const [rows,total]=await Promise.all([tx.ledgerJournal.findMany({where,include:journalInclude,orderBy:[{postedAt:'desc'},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.ledgerJournal.count({where})]);
   return {items:rows.map(journalView),total,page:q.page,limit:q.limit};
  });
 }
 detail(i:AuthRequest['identity'],id:string){
  return this.read(i,async tx=>{const j=await tx.ledgerJournal.findFirst({where:{id,state:'POSTED'},include:journalInclude});if(!j)throw new NotFoundException();return journalView(j);});
 }
 trialBalance(i:AuthRequest['identity']){
  return this.read(i,async tx=>{
   const rows=await tx.ledgerAccount.groupBy({by:['currency'],_sum:{debitTotal:true,creditTotal:true},_count:{_all:true}});
   return {currencies:['USD','CDF'].map(currency=>{
    const r=rows.find(x=>x.currency===currency),debit=r?._sum.debitTotal?.toFixed(0)??'0',credit=r?._sum.creditTotal?.toFixed(0)??'0';
    return {currency,debitTotal:debit,creditTotal:credit,difference:(BigInt(debit)-BigInt(credit)).toString(),balanced:debit===credit,accountCount:r?._count._all??0};
   })};
  });
 }
}
