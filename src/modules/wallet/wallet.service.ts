import { ForbiddenException,Injectable,NotFoundException,UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { AuthRequest } from '../auth/auth.guard';
import { can } from '../roles/permissions';
import { naturalBalance } from '../ledger/ledger.policy';
import { WALLET_KINDS,walletAmounts } from './wallet.policy';
import type { WalletCurrencyQuery,WalletHistoryQuery } from './wallet.dto';
type Tx=Prisma.TransactionClient;
type Identity=AuthRequest['identity'];
@Injectable()
export class WalletService{
 constructor(private readonly db:PrismaService){}
 private async read<T>(i:Identity,farmerId:string,admin:boolean,fn:(tx:Tx)=>Promise<T>){
  if(i.role!==(admin?'ADMIN':'FARMER')||!admin&&i.userId!==farmerId)throw new ForbiddenException();
  return this.db.$transaction(async tx=>{
   const s=await tx.session.findUnique({where:{id:i.sessionId},include:{user:{include:{permissions:true}}}});
   if(!s||s.userId!==i.userId||s.revokedAt||s.expiresAt<=new Date()||!s.user.active||s.user.role!==i.role)throw new UnauthorizedException();
   if(admin&&(!s.mfaVerifiedAt||!can(s.user,'wallets.read')))throw new ForbiddenException();
   const owner=await tx.user.findUnique({where:{id:farmerId},select:{role:true}});
   if(!owner||owner.role!=='FARMER')throw new NotFoundException();
   return fn(tx);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 balances(i:Identity,farmerId:string,q:WalletCurrencyQuery,admin=false){
  return this.read(i,farmerId,admin,async tx=>{
   const rows=await tx.ledgerAccount.findMany({where:{ownerId:farmerId,kind:{in:[...WALLET_KINDS]},currency:q.currency}});
   return {farmerId,currencies:(q.currency?[q.currency]:['USD','CDF']).map(currency=>({currency,...walletAmounts(rows.filter(r=>r.currency===currency).map(r=>({kind:r.kind,balance:naturalBalance(r.normalSide,BigInt(r.debitTotal.toFixed(0)),BigInt(r.creditTotal.toFixed(0)))})))})),withdrawalEnabled:false};
  });
 }
 history(i:Identity,farmerId:string,q:WalletHistoryQuery,admin=false){
  return this.read(i,farmerId,admin,async tx=>{
   const where:Prisma.LedgerEntryWhereInput={account:{ownerId:farmerId,kind:{in:[...WALLET_KINDS],...(q.kind?{equals:q.kind}:{})},currency:q.currency},journal:{state:'POSTED'}};
   const [rows,total]=await Promise.all([tx.ledgerEntry.findMany({where,include:{account:{select:{kind:true,currency:true}},journal:{select:{reference:true,sourceType:true,postedAt:true,reversedBy:{select:{reference:true}},reversalOf:{select:{reference:true}}}}},orderBy:[{journal:{postedAt:'desc'}},{id:'desc'}],skip:(q.page-1)*q.limit,take:q.limit}),tx.ledgerEntry.count({where})]);
   return {items:rows.map(e=>({id:e.id,account:e.account.kind,currency:e.account.currency,side:e.side,amount:e.amount.toString(),direction:e.side==='CREDIT'?'IN':'OUT',reference:e.journal.reference,sourceType:e.journal.sourceType,postedAt:e.journal.postedAt,reversedBy:e.journal.reversedBy?.reference??null,reversalOf:e.journal.reversalOf?.reference??null})),total,page:q.page,limit:q.limit};
  });
 }
}
