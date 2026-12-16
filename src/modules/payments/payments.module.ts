import { Module } from '@nestjs/common';
import { EscrowModule } from '../escrow/escrow.module';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { WalletModule } from '../wallet/wallet.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PermissionsGuard } from '../roles/permissions.guard';
import { PaymentProvider,ConfiguredPaymentProvider } from './payment.provider';
import { PaymentService } from './payment.service';
import { AdminPaymentController,CustomerPaymentController,PaymentWebhookController } from './payment.controller';
@Module({imports:[DatabaseModule,AuthModule,LedgerModule,WalletModule,InventoryModule,EscrowModule],controllers:[AdminPaymentController,CustomerPaymentController,PaymentWebhookController],providers:[{provide:PaymentProvider,useClass:ConfiguredPaymentProvider},PaymentService,PermissionsGuard],exports:[PaymentService]})
export class PaymentsModule{}
