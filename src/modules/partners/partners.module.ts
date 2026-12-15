import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { FarmersController,RidersController,AdminFarmersController,AdminRidersController,AdminKycController } from './partners.controller';
import { PartnersService } from './partners.service';
import { RiderOperationService } from './rider-operation.service';
import { RiderOperationController,AdminRiderOperationController } from './rider-operation.controller';
@Module({imports:[DatabaseModule,AuthModule],controllers:[FarmersController,RidersController,AdminFarmersController,AdminRidersController,AdminKycController,RiderOperationController,AdminRiderOperationController],providers:[PartnersService,RiderOperationService,PermissionsGuard],exports:[PartnersService,RiderOperationService]})
export class PartnersModule {}
