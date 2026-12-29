import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthCoreModule } from './common/auth/auth-core.module';
import { AuditCoreModule } from './common/audit.service';
import { SequenceModule } from './common/sequence.service';
import { AllExceptionsFilter } from './common/http/exception.filter';
import { HealthController } from './health.controller';
import { AuthModule } from './modules/auth/auth.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { BusinessModule } from './modules/business/business.module';
import { BranchesModule } from './modules/branches/branches.module';
import { UsersModule } from './modules/users/users.module';
import { RolesModule } from './modules/roles/roles.module';
import { AuditModule } from './modules/audit/audit.module';
import { PlatformModule } from './modules/platform/platform.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { PostingModule } from './common/accounting/posting.service';
import { CatalogueModule } from './modules/catalogue/catalogue.module';
import { ProductsModule } from './modules/products/products.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { SalesModule } from './modules/sales/sales.module';
import { ReportsModule } from './modules/reports/reports.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { ExpensesModule } from './modules/expenses/expenses.module';

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // Integration tests deliberately hammer auth endpoints (lockout tests).
      skipIf: () => process.env.NODE_ENV === 'test',
    }),
    PrismaModule,
    AuthCoreModule,
    AuditCoreModule,
    SequenceModule,
    PostingModule,
    AuthModule,
    OnboardingModule,
    BusinessModule,
    BranchesModule,
    UsersModule,
    RolesModule,
    AuditModule,
    PlatformModule,
    DashboardModule,
    CatalogueModule,
    ProductsModule,
    InventoryModule,
    NotificationsModule,
    SalesModule,
    PurchasingModule,
    ExpensesModule,
    ReportsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
