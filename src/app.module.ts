import { AlertsModule } from './modules/alerts/alerts.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { SupportModule } from './modules/support/support.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { RiderPayModule } from './modules/rider-pay/rider-pay.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { DisbursementsModule } from './modules/disbursements/disbursements.module';
import { EscrowModule } from './modules/escrow/escrow.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PayoutModule } from './modules/payouts/payout.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { MediaModule } from './modules/media/media.module';
import { PartnersModule } from './modules/partners/partners.module';
import { CustomersModule } from './modules/customers/customers.module';
import { UsersModule } from "./modules/users/users.module";
import { AuthModule } from './modules/auth/auth.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { AppLogger } from './common/app-logger';
import { HealthModule } from './modules/health/health.module';
@Module({ imports: [ConfigModule, HealthModule, AuthModule, UsersModule, CustomersModule, PartnersModule, MediaModule, CatalogModule, InventoryModule, PricingModule,PayoutModule,OrdersModule,LedgerModule,WalletModule,PaymentsModule,EscrowModule,DisbursementsModule,ReconciliationModule,RiderPayModule,DisputesModule,ReviewsModule,SupportModule,NotificationsModule,AlertsModule], providers: [AppLogger] })
export class AppModule {}
