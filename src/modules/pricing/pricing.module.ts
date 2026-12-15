import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { AdminPricingController,CustomerPricingController,FarmerPricingController,PublicPricingController } from './pricing.controller';
import { PricingService } from './pricing.service';
@Module({imports:[DatabaseModule,AuthModule],providers:[PricingService,PermissionsGuard],controllers:[AdminPricingController,CustomerPricingController,FarmerPricingController,PublicPricingController],exports:[PricingService]})
export class PricingModule {}
