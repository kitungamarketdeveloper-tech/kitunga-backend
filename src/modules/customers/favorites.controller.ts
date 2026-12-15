import { Body,Controller,Delete,Get,Header,HttpCode,Param,ParseUUIDPipe,Post,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { FavoritesService } from './favorites.service';
import { FavoritesQuery,FavoriteStatusDto } from './favorites.dto';
@ApiTags('Favoris Market') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('customers/me/favorites')
export class FavoritesController{
 constructor(private readonly svc:FavoritesService){}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:AuthRequest,@Query() q:FavoritesQuery){return this.svc.list(r.identity,q);}
 @Post('status') @HttpCode(200) @Header('Cache-Control','private, no-store') status(@Req() r:AuthRequest,@Body() dto:FavoriteStatusDto){return this.svc.status(r.identity,dto.productIds);}
 @Put(':productId') @Header('Cache-Control','private, no-store') add(@Req() r:AuthRequest,@Param('productId',ParseUUIDPipe) id:string){return this.svc.add(r.identity,id);}
 @Delete(':productId') @HttpCode(204) @Header('Cache-Control','private, no-store') async remove(@Req() r:AuthRequest,@Param('productId',ParseUUIDPipe) id:string){await this.svc.remove(r.identity,id);}
}
