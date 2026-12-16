import { Body,Controller,Get,Header,Headers,HttpCode,Param,ParseUUIDPipe,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { PaymentService } from './payment.service';
import { PaymentStartDto,PaymentQuery,PaymentWebhookDto } from './payment.dto';
@ApiTags('Paiement Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/orders/:id/payment')
export class CustomerPaymentController{
 constructor(private readonly svc:PaymentService){}
 @Post() @Header('Cache-Control','private, no-store') start(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:PaymentStartDto){return this.svc.start(r.identity,id,d);}
 @Get() @Header('Cache-Control','private, no-store') get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.get(r.identity,id);}
 @Post('refresh') @Header('Cache-Control','private, no-store') refresh(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.refresh(r.identity,id);}
}
@ApiTags('Paiements Admin') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/payments')
export class AdminPaymentController{
 constructor(private readonly svc:PaymentService){}
 @Get() @RequirePermission('payments.read') @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:PaymentQuery){return this.svc.list(r.identity,q);}
 @Get(':id') @RequirePermission('payments.read') @Header('Cache-Control','private, no-store') get(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.get(r.identity,id,true);}
 @Get(':id/observations') @RequirePermission('payments.read') @Header('Cache-Control','private, no-store') history(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:PaymentQuery){return this.svc.history(r.identity,id,q);}
 @Post(':id/refresh') @RequirePermission('payments.refresh') @Header('Cache-Control','private, no-store') refresh(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.refresh(r.identity,id,true);}
}
@ApiTags('Notifications PSP') @Controller('payments/webhooks')
export class PaymentWebhookController{
 constructor(private readonly svc:PaymentService){}
 @Post(':provider') @HttpCode(200) notify(@Param('provider') provider:string,@Body() d:PaymentWebhookDto,@Headers('x-kitunga-signature') signature?:string){return this.svc.webhook(provider,d,signature);}
}
