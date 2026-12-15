import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { PayoutService } from './payout.service';
import { PublicOperatorController,AdminOperatorController,PayoutController,AdminPayoutController } from './payout.controller';
@Module({imports:[DatabaseModule,AuthModule,MediaModule],controllers:[PublicOperatorController,AdminOperatorController,PayoutController,AdminPayoutController],providers:[PayoutService,PermissionsGuard]})
export class PayoutModule{}
