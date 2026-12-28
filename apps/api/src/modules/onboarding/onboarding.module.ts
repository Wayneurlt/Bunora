import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OnboardingController } from './onboarding.controller';
import { ProvisioningService } from './provisioning.service';

@Module({
  imports: [AuthModule],
  controllers: [OnboardingController],
  providers: [ProvisioningService],
  exports: [ProvisioningService],
})
export class OnboardingModule {}
