import { Body,Controller,Delete,Get,Header,Param,ParseUUIDPipe,Post,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { DisbursementService } from './disbursement.service';
import { DisbursementQuery,RefundDto,WithdrawalDto,WithdrawalQuoteDto,WithdrawalRuleDto } from './disbursement.dto';
@ApiTags('Retraits Farmer') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('farmers/me/withdrawals')
export class FarmerWithdrawalController{
 constructor(private readonly svc:DisbursementService){}
 @Post('quote') @Header('Cache-Control','private, no-store') quote(@Req() r:AuthRequest,@Body() d:WithdrawalQuoteDto){return this.svc.quote(r.identity,d);}
 @Post() @Header('Cache-Control','private, no-store') withdraw(@Req() r:AuthRequest,@Body() d:WithdrawalDto){return this.svc.withdraw(r.identity,d);}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:DisbursementQuery){return this.svc.list(r.identity,q,'FARMER');}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id,'FARMER');}
 @Post(':id/cancel') cancel(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.cancel(r.identity,id);}
}
@ApiTags('Remboursements Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/refunds')
export class CustomerRefundController{
 constructor(private readonly svc:DisbursementService){}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:DisbursementQuery){return this.svc.list(r.identity,q,'CUSTOMER');}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id,'CUSTOMER');}
}
@ApiTags('Décaissements Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/disbursements')
export class AdminDisbursementController{
 constructor(private readonly svc:DisbursementService){}
 @Get('rules') @RequirePermission('disbursements.read') rules(@Req() r:AuthRequest){return this.svc.rules(r.identity);}
 @Put('rules') @RequirePermission('withdrawal.rules.manage') saveRule(@Req() r:AuthRequest,@Body() d:WithdrawalRuleDto){return this.svc.saveRule(r.identity,d);}
 @Delete('rules/:id') @RequirePermission('withdrawal.rules.manage') retireRule(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.retireRule(r.identity,id);}
 @Post('payments/:id/refund') @RequirePermission('disbursements.manage') refund(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:RefundDto){return this.svc.refund(r.identity,id,d);}
 @Get() @RequirePermission('disbursements.read') @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:DisbursementQuery){return this.svc.list(r.identity,q,'ADMIN');}
 @Get(':id') @RequirePermission('disbursements.read') @Header('Cache-Control','private, no-store') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.detail(r.identity,id,'ADMIN');}
 @Get(':id/observations') @RequirePermission('disbursements.read') @Header('Cache-Control','private, no-store') history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:DisbursementQuery){return this.svc.history(r.identity,id,q);}
 @Post(':id/dispatch') @RequirePermission('disbursements.dispatch') dispatch(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.dispatch(r.identity,id);}
 @Post(':id/refresh') @RequirePermission('disbursements.dispatch') refresh(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.refresh(r.identity,id);}
 @Post(':id/cancel') @RequirePermission('disbursements.manage') cancel(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.cancel(r.identity,id,true);}
}
