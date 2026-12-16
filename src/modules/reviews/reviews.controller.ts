import { Body,Controller,Get,Post,Param,ParseUUIDPipe,Query,Req,UseGuards } from '@nestjs/common';
import { IsUUID,IsString,IsIn,IsInt,Min,Max,MaxLength,MinLength,IsBoolean } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { ReviewsService } from './reviews.service';
class ReviewDto{@IsUUID() orderId!:string;@IsIn(['PRODUCT','FARMER']) targetKind!:string;@IsUUID() targetId!:string;@IsInt() @Min(1) @Max(5) rating!:number;@IsString() @MaxLength(2000) comment!:string;}
class ModerateDto{@IsBoolean() hidden!:boolean;@IsString() @MinLength(10) @MaxLength(1000) reason!:string;}
class PageDto{@Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;@Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;}
@Controller('reviews')
export class ReviewsController{
 constructor(private svc:ReviewsService){}
 @Post() @UseGuards(AuthGuard) create(@Req() r:AuthRequest,@Body() d:ReviewDto){return this.svc.create(r.identity,d);}
 @Get('products/:id') products(@Param('id',ParseUUIDPipe) id:string,@Query() q:PageDto){return this.svc.publicList('PRODUCT',id,q.page,q.limit);}
 @Get('farmers/:id') farmers(@Param('id',ParseUUIDPipe) id:string,@Query() q:PageDto){return this.svc.publicList('FARMER',id,q.page,q.limit);}
}
@Controller('admin/reviews') @UseGuards(AuthGuard)
export class AdminReviewsController{
 constructor(private svc:ReviewsService){}
 @Get() list(@Req() r:AuthRequest,@Query() q:PageDto){return this.svc.adminList(r.identity,q.page,q.limit);}
 @Post(':id/moderation') moderate(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() d:ModerateDto){return this.svc.moderate(r.identity,id,d.hidden,d.reason);}
}
