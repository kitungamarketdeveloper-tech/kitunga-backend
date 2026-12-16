import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { DisbursementProvider,ConfiguredDisbursementProvider } from './disbursement.provider';
import { DisbursementService } from './disbursement.service';
import { FarmerWithdrawalController,CustomerRefundController,AdminDisbursementController } from './disbursement.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[FarmerWithdrawalController,CustomerRefundController,AdminDisbursementController],providers:[{provide:DisbursementProvider,useClass:ConfiguredDisbursementProvider},DisbursementService,PermissionsGuard],exports:[DisbursementService]})
export class DisbursementsModule{}
