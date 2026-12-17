import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { AuthGuard, type AuthRequest } from '../auth/auth.guard';
import { PermissionsGuard, RequirePermission } from '../roles/permissions.guard';
import { MediaService, type UploadFile } from './media.service';
import { UploadMediaDto } from './media.dto';
import { MAX_BYTES, PURPOSES } from './media.policy';
@ApiTags('Médias') @ApiBearerAuth() @UseGuards(AuthGuard) @Controller('media')
export class MediaController {
 constructor(private readonly svc:MediaService){}
 @Post() @Header('Cache-Control','no-store') @ApiConsumes('multipart/form-data') @ApiBody({schema:{type:'object',required:['purpose','file'],properties:{purpose:{type:'string',enum:[...PURPOSES]},file:{type:'string',format:'binary'}}}})
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:MAX_BYTES,files:1,fields:1,parts:3,fieldSize:64}}))
 upload(@Req() r:AuthRequest,@Body() dto:UploadMediaDto,@UploadedFile() file:UploadFile){return this.svc.upload(r.identity,dto.purpose,file);}
 @Get() @Header('Cache-Control','no-store') list(@Req() r:AuthRequest){return this.svc.list(r.identity.userId);}
 @Get('library') @Header('Cache-Control','no-store') library(@Req() r:AuthRequest){return this.svc.library(r.identity);}
 @Get(':id/download') @Header('Cache-Control','no-store') download(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.download(r.identity.userId,id);}
 @Delete(':id') @HttpCode(204) async remove(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){await this.svc.remove(r.identity.userId,id);}
}
@ApiTags('Pièces KYC') @ApiBearerAuth() @UseGuards(AuthGuard,PermissionsGuard) @RequirePermission('kyc.read') @Controller('admin/kyc')
export class AdminKycMediaController {
 constructor(private readonly svc:MediaService){}
 @Get(':id/documents/:documentId/download') @Header('Cache-Control','no-store') document(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string,@Param('documentId',ParseUUIDPipe) documentId:string){return this.svc.kycDownload(r.identity.userId,id,documentId);}
 @Get(':id/evidence/download') @Header('Cache-Control','no-store') download(@Req() r:AuthRequest,@Param('id',ParseUUIDPipe) id:string){return this.svc.kycDownload(r.identity.userId,id);}
}
