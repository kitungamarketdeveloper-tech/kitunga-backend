import { Body,Controller,Delete,Get,Header,Param,ParseUUIDPipe,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { MarketContextDto } from '../catalog/market-query.dto';
import { CartLineDto,CartRevisionDto } from './cart.dto';
import { CartService } from './cart.service';
@ApiTags('Panier Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/cart')
export class CartController{
 constructor(private readonly svc:CartService){}
 @Get() @Header('Cache-Control','private, no-store') get(@Req() r:AuthRequest,@Query() c:MarketContextDto){return this.svc.get(r.identity,c);}
 @Put('lines') @Header('Cache-Control','private, no-store') set(@Req() r:AuthRequest,@Body() d:CartLineDto){return this.svc.setLine(r.identity,d);}
 @Delete('lines/:id') @Header('Cache-Control','private, no-store') remove(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Query() d:CartRevisionDto){return this.svc.remove(r.identity,d,id);}
 @Delete() @Header('Cache-Control','private, no-store') clear(@Req() r:AuthRequest,@Query() d:CartRevisionDto){return this.svc.remove(r.identity,d);}
}
