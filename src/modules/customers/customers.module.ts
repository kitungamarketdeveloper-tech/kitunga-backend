import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { CustomersController, AdminCustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[CustomersController,AdminCustomersController],providers:[CustomersService,PermissionsGuard],exports:[CustomersService]})
export class CustomersModule {}
