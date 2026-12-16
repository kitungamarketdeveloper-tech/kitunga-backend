import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { RiderPayService } from './rider-pay.service';
import { AdminRiderPayController,RiderEarningsController } from './rider-pay.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[AdminRiderPayController,RiderEarningsController],providers:[RiderPayService,PermissionsGuard]})
export class RiderPayModule{}
