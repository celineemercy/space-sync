import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';

export type AppConfigResponse = {
  minAndroidVersionCode: number;
  latestAndroidVersionCode: number | null;
  playStoreUrl: string | null;
  privacyPolicyUrl: string | null;
  termsUrl: string | null;
  accountDeletionUrl: string | null;
  supportEmail: string | null;
  campusTimeZone: string;
};

@Controller('app')
@SkipThrottle()
export class AppConfigController {
  constructor(private readonly config: ConfigService) {}

  @Get('config')
  getConfig(): AppConfigResponse {
    const minAndroidVersionCode =
      this.config.get<number>('MIN_ANDROID_VERSION_CODE') ?? 1;
    const latestAndroidVersionCode =
      this.config.get<number>('LATEST_ANDROID_VERSION_CODE') ?? null;

    return {
      minAndroidVersionCode,
      latestAndroidVersionCode,
      playStoreUrl: this.config.get<string>('PLAY_STORE_URL') ?? null,
      privacyPolicyUrl: this.config.get<string>('PRIVACY_POLICY_URL') ?? null,
      termsUrl: this.config.get<string>('TERMS_URL') ?? null,
      accountDeletionUrl:
        this.config.get<string>('ACCOUNT_DELETION_URL') ?? null,
      supportEmail: this.config.get<string>('SUPPORT_EMAIL') ?? null,
      campusTimeZone:
        this.config.get<string>('CAMPUS_TIMEZONE') ?? 'Asia/Jakarta',
    };
  }
}
