import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { MediaController, AdminKycMediaController } from './media.controller';
import { MediaService } from './media.service';
import { StorageService } from './storage.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[MediaController,AdminKycMediaController],providers:[MediaService,StorageService,PermissionsGuard],exports:[MediaService,StorageService]})
export class MediaModule {}
