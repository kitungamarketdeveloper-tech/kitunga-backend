import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { CustomersController, AdminCustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { BusinessService } from './business.service';
import { BusinessController,AdminBusinessController } from './business.controller';
@Module({imports:[DatabaseModule,AuthModule],controllers:[CustomersController,AdminCustomersController,BusinessController,AdminBusinessController],providers:[CustomersService,BusinessService,PermissionsGuard],exports:[CustomersService]})
export class CustomersModule {}
