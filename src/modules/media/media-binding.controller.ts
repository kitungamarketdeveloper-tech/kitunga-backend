import { Body,Controller,Delete,Get,Header,HttpCode,Param,ParseUUIDPipe,Put,Query,Req,UseGuards } from '@nestjs/common';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { AuthGuard,type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard,RequirePermission } from '../roles/permissions.guard';
import { BindMediaDto,BannerMediaDto,BannerQueryDto } from './media-binding.dto';
import { MediaBindingService } from './media-binding.service';
@ApiTags('Photo de profil') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('media/profile')
export class ProfileMediaController{
 constructor(private readonly svc:MediaBindingService){}
 @Get() @Header('Cache-Control','no-store') get(@Req() r:AuthRequest){return this.svc.profile(r.identity);}
 @Put() @Header('Cache-Control','no-store') bind(@Req() r:AuthRequest,@Body() dto:BindMediaDto){return this.svc.bindProfile(r.identity,dto.mediaId);}
 @Delete() @HttpCode(204) async remove(@Req() r:AuthRequest){await this.svc.unbind(r.identity,'PROFILE',r.identity.userId);}
}
@ApiTags('Images catalogue') @Controller('catalog')
export class PublicMediaController{
 constructor(private readonly svc:MediaBindingService){}
 @Get('categories/:id/image') @Header('Cache-Control','no-store') category(@Param('id',ParseUUIDPipe) id:string){return this.svc.categoryImage(id);}
 @Get('banners') @Header('Cache-Control','no-store') banners(@Query() q:BannerQueryDto){return this.svc.banners(q.segment);}
}
@ApiTags('Administration médias catalogue') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('catalog.manage') @Controller('admin/catalog')
export class AdminMediaBindingController{
 constructor(private readonly svc:MediaBindingService){}
 @Put('categories/:id/image') @Header('Cache-Control','no-store') category(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:BindMediaDto){return this.svc.bindCategory(r.identity,id,dto.mediaId);}
 @Delete('categories/:id/image') @HttpCode(204) async removeCategory(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){await this.svc.unbind(r.identity,'CATEGORY',id);}
 @Get('banners') @Header('Cache-Control','no-store') banners(){return this.svc.adminBanners();}
 @Put('banners/:id') @Header('Cache-Control','no-store') banner(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Body() dto:BannerMediaDto){return this.svc.bindBanner(r.identity,id,dto);}
 @Delete('banners/:id') @HttpCode(204) async removeBanner(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){await this.svc.unbind(r.identity,'BANNER',id);}
}
