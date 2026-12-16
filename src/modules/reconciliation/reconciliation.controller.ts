import { Body,Controller,Get,Header,Param,ParseUUIDPipe,Post,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationQuery,ReviewDto,StatementDto } from './reconciliation.dto';
@ApiTags('Rapprochement PSP') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @Controller('admin/reconciliation')
export class ReconciliationController{
 constructor(private readonly svc:ReconciliationService){}
 @Post('statements') @RequirePermission('reconciliation.import') importStatement(@Req() r:AuthRequest,@Body() d:StatementDto){return this.svc.importStatement(r.identity,d);}
 @Get('runs') @RequirePermission('reconciliation.read') @Header('Cache-Control','private, no-store') runs(@Req() r:AuthRequest,@Query() q:ReconciliationQuery){return this.svc.runs(r.identity,q);}
 @Get('runs/:id/lines') @RequirePermission('reconciliation.read') @Header('Cache-Control','private, no-store') lines(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:ReconciliationQuery){return this.svc.lines(r.identity,id,q);}
 @Get('runs/:id/findings') @RequirePermission('reconciliation.read') @Header('Cache-Control','private, no-store') runFindings(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:ReconciliationQuery){return this.svc.findings(r.identity,q,id);}
 @Get('findings') @RequirePermission('reconciliation.read') @Header('Cache-Control','private, no-store') findings(@Req() r:AuthRequest,@Query() q:ReconciliationQuery){return this.svc.findings(r.identity,q);}
 @Post('findings/:id/review') @RequirePermission('reconciliation.review') review(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:ReviewDto){return this.svc.review(r.identity,id,d.note);}
 @Get('controls') @RequirePermission('reconciliation.read') @Header('Cache-Control','private, no-store') controls(@Req() r:AuthRequest){return this.svc.controls(r.identity);}
}
