import { describe, expect, it } from 'vitest';
import { BASE_REDIS_OPTIONS } from './redis.service.js';

describe('BASE_REDIS_OPTIONS', () => {
  it('enables dual-stack DNS lookup and bounded fail-fast client settings', () => {
    expect(BASE_REDIS_OPTIONS).toEqual({
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      family: 0,
    });
  });
});
