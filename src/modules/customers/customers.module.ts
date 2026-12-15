import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { MediaModule } from '../media/media.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { CustomersController, AdminCustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { FavoritesService } from './favorites.service';
import { FavoritesController } from './favorites.controller';
import { BusinessService } from './business.service';
import { BusinessController,AdminBusinessController } from './business.controller';
@Module({imports:[DatabaseModule,AuthModule,MediaModule],controllers:[CustomersController,AdminCustomersController,BusinessController,AdminBusinessController,FavoritesController],providers:[CustomersService,BusinessService,FavoritesService,PermissionsGuard],exports:[CustomersService]})
export class CustomersModule {}
