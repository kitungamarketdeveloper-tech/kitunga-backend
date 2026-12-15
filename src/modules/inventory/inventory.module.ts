import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { InventoryService } from './inventory.service';
import { FarmerInventoryController, FarmerInventoryListController, AdminInventoryController } from './inventory.controller';
@Module({imports:[DatabaseModule,AuthModule],providers:[InventoryService,PermissionsGuard],controllers:[FarmerInventoryController,FarmerInventoryListController,AdminInventoryController],exports:[InventoryService]})
export class InventoryModule {}
