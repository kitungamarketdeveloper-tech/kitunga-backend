import { Body,Controller,Delete,Get,Header,Param,ParseUUIDPipe,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { WalletService } from './wallet.service';
import { CommissionService } from './commission.service';
import { WalletCurrencyQuery,WalletHistoryQuery,CommissionRuleQuery,CommissionRuleDto } from './wallet.dto';
@ApiTags('Portefeuille Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me')
export class FarmerWalletController{
 constructor(private readonly wallet:WalletService,private readonly commission:CommissionService){}
 @Get('wallet') @Header('Cache-Control','private, no-store') balances(@Req() r:AuthRequest,@Query() q:WalletCurrencyQuery){return this.wallet.balances(r.identity,r.identity.userId,q);}
 @Get('wallet/history') @Header('Cache-Control','private, no-store') history(@Req() r:AuthRequest,@Query() q:WalletHistoryQuery){return this.wallet.history(r.identity,r.identity.userId,q);}
 @Get('orders/:id/commission') @Header('Cache-Control','private, no-store') order(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.commission.order(r.identity,id);}
}
@ApiTags('Portefeuilles Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('wallets.read') @Controller('admin/farmers/:id/wallet')
export class AdminWalletController{
 constructor(private readonly wallet:WalletService){}
 @Get() @Header('Cache-Control','private, no-store') balances(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:WalletCurrencyQuery){return this.wallet.balances(r.identity,id,q,true);}
 @Get('history') @Header('Cache-Control','private, no-store') history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:WalletHistoryQuery){return this.wallet.history(r.identity,id,q,true);}
}
@ApiTags('Commissions Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/commissions')
export class AdminCommissionController{
 constructor(private readonly svc:CommissionService){}
 @Get('rules') @RequirePermission('commissions.read') @Header('Cache-Control','private, no-store') rules(@Req() r:AuthRequest,@Query() q:CommissionRuleQuery){return this.svc.rules(r.identity,q);}
 @Put('rules') @RequirePermission('commissions.manage') save(@Req() r:AuthRequest,@Body() d:CommissionRuleDto){return this.svc.save(r.identity,d);}
 @Delete('rules/:id') @RequirePermission('commissions.manage') retire(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.retire(r.identity,id);}
 @Get('orders/:id') @RequirePermission('commissions.read') @Header('Cache-Control','private, no-store') order(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.order(r.identity,id,true);}
}
