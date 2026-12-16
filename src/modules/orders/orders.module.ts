import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CustomersModule } from '../customers/customers.module';
import { PartnersModule } from '../partners/partners.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { OrderGeographyService } from './order-geography.service';
import { OrdersService } from './orders.service';
import { CheckoutExpiryService } from './checkout-expiry.service';
import { CustomerOrdersController,FarmerOrdersController,AdminOrdersController } from './orders.controller';
@Module({imports:[DatabaseModule,AuthModule,CustomersModule,PartnersModule,InventoryModule],controllers:[CustomerOrdersController,FarmerOrdersController,AdminOrdersController],providers:[OrdersService,CheckoutExpiryService,OrderGeographyService,PermissionsGuard],exports:[OrdersService,CheckoutExpiryService,OrderGeographyService]})
export class OrdersModule{}
