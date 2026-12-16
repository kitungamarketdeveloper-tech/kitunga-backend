import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationController } from './reconciliation.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[ReconciliationController],providers:[ReconciliationService,PermissionsGuard]})
export class ReconciliationModule{}
