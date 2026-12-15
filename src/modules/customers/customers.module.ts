import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { MediaModule } from '../media/media.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { CustomersController, AdminCustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { PricingModule } from '../pricing/pricing.module';
import { CartService } from './cart.service';
import { CartController } from './cart.controller';
import { FavoritesService } from './favorites.service';
import { FavoritesController } from './favorites.controller';
import { BusinessService } from './business.service';
import { BusinessController,AdminBusinessController } from './business.controller';
@Module({imports:[DatabaseModule,AuthModule,MediaModule,PricingModule],controllers:[CustomersController,AdminCustomersController,BusinessController,AdminBusinessController,FavoritesController,CartController],providers:[CustomersService,BusinessService,FavoritesService,CartService,PermissionsGuard],exports:[CustomersService,CartService]})
export class CustomersModule {}
