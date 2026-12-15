import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { FarmersController,RidersController,AdminFarmersController,AdminRidersController,AdminKycController } from './partners.controller';
import { PartnersService } from './partners.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[FarmersController,RidersController,AdminFarmersController,AdminRidersController,AdminKycController],providers:[PartnersService,PermissionsGuard],exports:[PartnersService]})
export class PartnersModule {}
