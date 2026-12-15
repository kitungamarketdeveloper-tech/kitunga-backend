import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { UsersController,OwnSessionsController,SecurityRegistryController } from './users.controller';
import { UsersService } from './users.service';
@Module({imports:[DatabaseModule,AuthModule],controllers:[UsersController,OwnSessionsController,SecurityRegistryController],providers:[UsersService,PermissionsGuard]})
export class UsersModule {}
