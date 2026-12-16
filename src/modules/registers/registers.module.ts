import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { RegistersController } from './registers.controller';
import { RegistersService } from './registers.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [RegistersController],
  providers: [RegistersService],
})
export class RegistersModule {}
