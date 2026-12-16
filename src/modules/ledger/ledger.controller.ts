import { Controller,Get,Header,Param,ParseUUIDPipe,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { LedgerService } from './ledger.service';
import { LedgerAccountQuery,LedgerJournalQuery } from './ledger.dto';
@ApiTags('Ledger comptable') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('ledger.read') @Controller('admin/ledger')
export class LedgerController{
 constructor(private readonly svc:LedgerService){}
 @Get('accounts') @Header('Cache-Control','private, no-store') accounts(@Req() r:AuthRequest,@Query() q:LedgerAccountQuery){return this.svc.accounts(r.identity,q);}
 @Get('journals') @Header('Cache-Control','private, no-store') journals(@Req() r:AuthRequest,@Query() q:LedgerJournalQuery){return this.svc.journals(r.identity,q);}
 @Get('journals/:id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id);}
 @Get('trial-balance') @Header('Cache-Control','private, no-store') trial(@Req() r:AuthRequest){return this.svc.trialBalance(r.identity);}
}
