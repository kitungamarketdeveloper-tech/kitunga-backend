import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { ReviewsService } from './reviews.service';
import { ReviewsController,AdminReviewsController } from './reviews.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule],controllers:[ReviewsController,AdminReviewsController],providers:[ReviewsService]})
export class ReviewsModule{}
