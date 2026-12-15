import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[UsersController],providers:[UsersService,PermissionsGuard]})
export class UsersModule {}
