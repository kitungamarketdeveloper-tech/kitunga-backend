import { Module } from '@nestjs/common';
import { EscrowModule } from '../escrow/escrow.module';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CustomersModule } from '../customers/customers.module';
import { PartnersModule } from '../partners/partners.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { OrderGeographyService } from './order-geography.service';
import { DeliveryService } from './delivery.service';
import { AdminDeliveryController,CustomerDeliveryController } from './delivery.controller';
import { PreparationService } from './preparation.service';
import { FarmerPreparationController,AdminPreparationController } from './preparation.controller';
import { MissionsService } from './missions.service';
import { AdminMissionsController,RiderMissionsController,FarmerHandoverController } from './missions.controller';
import { TrackingService } from './tracking.service';
import { RoutingService } from './routing.service';
import { TrackingGateway } from './tracking.gateway';
import { CustomerTrackingController,AdminTrackingController,RiderTrackingController } from './tracking.controller';
import { AdminFleetController } from './fleet-tracking.controller';
import { FleetTrackingService } from './fleet-tracking.service';
import { DeliveryConfirmationService } from './delivery-confirmation.service';
import { CustomerConfirmationController,RiderConfirmationController,AdminIncidentController,FarmerIncidentController } from './delivery-confirmation.controller';
import { OrdersService } from './orders.service';
import { CheckoutExpiryService } from './checkout-expiry.service';
import { CustomerOrdersController,FarmerOrdersController,AdminOrdersController } from './orders.controller';
@Module({imports:[DatabaseModule,AuthModule,CustomersModule,PartnersModule,InventoryModule,EscrowModule],controllers:[CustomerOrdersController,FarmerOrdersController,AdminOrdersController,AdminDeliveryController,CustomerDeliveryController,FarmerPreparationController,AdminPreparationController,AdminMissionsController,RiderMissionsController,FarmerHandoverController,CustomerTrackingController,AdminTrackingController,RiderTrackingController,AdminFleetController,CustomerConfirmationController,RiderConfirmationController,AdminIncidentController,FarmerIncidentController],providers:[FleetTrackingService,OrdersService,CheckoutExpiryService,OrderGeographyService,DeliveryService,PreparationService,MissionsService,TrackingService,RoutingService,TrackingGateway,DeliveryConfirmationService,PermissionsGuard],exports:[OrdersService,CheckoutExpiryService,OrderGeographyService,DeliveryService,PreparationService,MissionsService]})
export class OrdersModule{}
