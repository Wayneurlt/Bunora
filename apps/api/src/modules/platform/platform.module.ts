import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformController } from './platform.controller';
import { PlatformInsightsController } from './platform-insights.controller';
import { PlatformTeamController } from './platform-team.controller';
import { PlatformBillingController } from './platform-billing.controller';

@Module({ imports: [AuthModule], controllers: [PlatformController, PlatformInsightsController, PlatformTeamController, PlatformBillingController] })
export class PlatformModule {}
