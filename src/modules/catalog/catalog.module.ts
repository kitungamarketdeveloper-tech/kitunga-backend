import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { CatalogController, FarmerCatalogController, AdminCatalogController } from './catalog.controller';
import { MarketSearchService } from './market-search.service';
import { CatalogService } from './catalog.service';
@Module({imports:[DatabaseModule,AuthModule,MediaModule],controllers:[CatalogController,FarmerCatalogController,AdminCatalogController],providers:[CatalogService,MarketSearchService,PermissionsGuard]})
export class CatalogModule {}
