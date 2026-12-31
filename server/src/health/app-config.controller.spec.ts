import { describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { AppConfigController } from './app-config.controller.js';

describe('AppConfigController', () => {
  it('returns safe defaults when optional env vars are omitted', () => {
    const config = {
      get: () => undefined,
    } as unknown as ConfigService;
    const controller = new AppConfigController(config);

    expect(controller.getConfig()).toEqual({
      minAndroidVersionCode: 1,
      latestAndroidVersionCode: null,
      playStoreUrl: null,
      privacyPolicyUrl: null,
      termsUrl: null,
      accountDeletionUrl: null,
      supportEmail: null,
      campusTimeZone: 'Asia/Jakarta',
    });
  });

  it('returns configured Play Store, legal URLs, and version bounds', () => {
    const values: Record<string, unknown> = {
      MIN_ANDROID_VERSION_CODE: 5,
      LATEST_ANDROID_VERSION_CODE: 8,
      PLAY_STORE_URL:
        'https://play.google.com/store/apps/details?id=com.spacesync.app',
      PRIVACY_POLICY_URL: 'https://spacesync.example.edu/privacy',
      TERMS_URL: 'https://spacesync.example.edu/terms',
      ACCOUNT_DELETION_URL: 'https://spacesync.example.edu/delete-account',
      SUPPORT_EMAIL: 'support@spacesync.example.edu',
      CAMPUS_TIMEZONE: 'Asia/Tokyo',
    };
    const config = {
      get: (key: string) => values[key],
    } as unknown as ConfigService;
    const controller = new AppConfigController(config);

    expect(controller.getConfig()).toEqual({
      minAndroidVersionCode: 5,
      latestAndroidVersionCode: 8,
      playStoreUrl:
        'https://play.google.com/store/apps/details?id=com.spacesync.app',
      privacyPolicyUrl: 'https://spacesync.example.edu/privacy',
      termsUrl: 'https://spacesync.example.edu/terms',
      accountDeletionUrl: 'https://spacesync.example.edu/delete-account',
      supportEmail: 'support@spacesync.example.edu',
      campusTimeZone: 'Asia/Tokyo',
    });
  });
});
