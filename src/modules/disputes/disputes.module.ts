import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { DisputesService } from './disputes.service';
import { DisputesController } from './disputes.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[DisputesController],providers:[DisputesService]})
export class DisputesModule{}
