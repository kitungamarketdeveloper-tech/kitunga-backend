import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { WalletService } from './wallet.service';
import { CommissionService } from './commission.service';
import { FarmerWalletController,AdminWalletController,AdminCommissionController } from './wallet.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[FarmerWalletController,AdminWalletController,AdminCommissionController],providers:[WalletService,CommissionService,PermissionsGuard],exports:[WalletService,CommissionService]})
export class WalletModule{}
