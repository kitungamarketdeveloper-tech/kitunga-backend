import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module';
import { AUTH_CONFIG, authConfig } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { FarmerAuthService } from './farmer-auth.service';
import { FarmerAuthController } from './farmer-auth.controller';
import { RiderAuthService } from './rider-auth.service';
import { RiderAuthController,AdminRiderProvisionController } from './rider-auth.controller';
import { PermissionsGuard } from '../roles/permissions.guard';
import { AdminAuthService } from './admin-auth.service';
import { AdminAuthController,AdminProvisionController } from './admin-auth.controller';
import { EmailSender,ConfiguredEmailSender } from './email.service';
import { AccountSecurityController } from './account-security.controller';
import { AccountSecurityService } from './account-security.service';
import { FinancialPinService } from './financial-pin.service';
import { FinancialPinController } from './financial-pin.controller';
import { AuthRateLimit } from './rate-limit.service';
import { ConfiguredSmsSender, SmsSender } from './sms.service';
@Module({imports:[DatabaseModule,JwtModule.registerAsync({useFactory:()=>({secret:authConfig(process.env).jwtSecret,signOptions:{algorithm:'HS256',issuer:'kitunga-backend',audience:'kitunga-apps',expiresIn:900},verifyOptions:{algorithms:['HS256'],issuer:'kitunga-backend',audience:'kitunga-apps'}})})],controllers:[AuthController,FarmerAuthController,RiderAuthController,AdminRiderProvisionController,AdminAuthController,AdminProvisionController,AccountSecurityController,FinancialPinController],providers:[{provide:AUTH_CONFIG,useFactory:()=>authConfig(process.env)},{provide:SmsSender,useClass:ConfiguredSmsSender},AuthRateLimit,AuthService,FarmerAuthService,RiderAuthService,AdminAuthService,AccountSecurityService,FinancialPinService,{provide:EmailSender,useClass:ConfiguredEmailSender},PermissionsGuard,AuthGuard],exports:[AuthGuard,JwtModule,FinancialPinService,AUTH_CONFIG,AuthRateLimit,SmsSender]})
export class AuthModule {}
