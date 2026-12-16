import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[LedgerController],providers:[LedgerService,PermissionsGuard],exports:[LedgerService]})
export class LedgerModule{}
