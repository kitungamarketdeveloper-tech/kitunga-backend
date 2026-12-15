import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { MediaController, AdminKycMediaController } from './media.controller';
import { MediaService } from './media.service';
import { MediaBindingService } from './media-binding.service';
import { ProfileMediaController,PublicMediaController,AdminMediaBindingController } from './media-binding.controller';
import { StorageService } from './storage.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[MediaController,AdminKycMediaController,ProfileMediaController,PublicMediaController,AdminMediaBindingController],providers:[MediaService,StorageService,MediaBindingService,PermissionsGuard],exports:[MediaService,StorageService,MediaBindingService]})
export class MediaModule {}
