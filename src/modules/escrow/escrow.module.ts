import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { EscrowService } from './escrow.service';
import { AdminEscrowController,CustomerEscrowController,FarmerEscrowController } from './escrow.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[AdminEscrowController,CustomerEscrowController,FarmerEscrowController],providers:[EscrowService,PermissionsGuard],exports:[EscrowService]})
export class EscrowModule{}
