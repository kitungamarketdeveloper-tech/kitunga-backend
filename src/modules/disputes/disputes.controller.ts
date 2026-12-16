import { Body,Controller,Get,Post,Param,ParseUUIDPipe,Query,Req,UseGuards } from '@nestjs/common';
import { IsUUID,IsString,MinLength,MaxLength,IsIn,IsInt,Min,Max } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { DisputesService } from './disputes.service';
class OpenDto{@IsUUID() orderId!:string;@IsString() @MinLength(10) @MaxLength(2000) reason!:string;}
class MessageDto{@IsString() @MinLength(1) @MaxLength(4000) body!:string;}
class DecisionDto{@IsIn(['DISMISS','RELEASE_VERIFIED','REFUND_REVIEW']) action!:string;@IsString() @MinLength(10) @MaxLength(2000) reason!:string;}
class PageDto{@Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;@Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;}
@Controller('disputes') @UseGuards(AuthGuard)
export class DisputesController{
 constructor(private svc:DisputesService){}
 @Post() open(@Req() r:AuthRequest,@Body() d:OpenDto){return this.svc.open(r.identity,d.orderId,d.reason);}
 @Get() list(@Req() r:AuthRequest,@Query() q:PageDto){return this.svc.list(r.identity,q.page,q.limit);}
 @Get(':id') detail(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() q:PageDto){return this.svc.detail(r.identity,id,q.page,q.limit);}
 @Post(':id/messages') message(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:MessageDto){return this.svc.message(r.identity,id,d.body);}
 @Post(':id/decision') propose(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:DecisionDto){return this.svc.propose(r.identity,id,d.action,d.reason);}
 @Post(':id/approve') approve(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.approve(r.identity,id);}
}
