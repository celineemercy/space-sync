import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppAttestationGuard } from './app-attestation.guard.js';

function createContext(
  headers: Record<string, string | undefined> = {},
  ip = '203.0.113.10',
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers, ip }),
    }),
  } as unknown as ExecutionContext;
}

function createConfig(values: Record<string, unknown>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('AppAttestationGuard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('acts as a no-op when APP_ATTESTATION_REQUIRED is disabled', async () => {
    const guard = new AppAttestationGuard(
      createConfig({ APP_ATTESTATION_REQUIRED: false }),
    );
    await expect(guard.canActivate(createContext())).resolves.toBe(true);
  });

  it('rejects requests without an attestation header when enabled', async () => {
    const guard = new AppAttestationGuard(
      createConfig({ APP_ATTESTATION_REQUIRED: true }),
    );
    await expect(guard.canActivate(createContext())).rejects.toMatchObject({
      status: 403,
      response: { code: 'ATTESTATION_REQUIRED' },
    });
  });

  it('verifies Turnstile tokens when provided', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    const guard = new AppAttestationGuard(
      createConfig({
        APP_ATTESTATION_REQUIRED: true,
        TURNSTILE_SECRET_KEY: 'secret-key',
      }),
    );

    await expect(
      guard.canActivate(createContext({ 'x-turnstile-token': 'tok-123' })),
    ).resolves.toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid Turnstile tokens with 403', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false }), { status: 200 }),
    );
    const guard = new AppAttestationGuard(
      createConfig({
        APP_ATTESTATION_REQUIRED: true,
        TURNSTILE_SECRET_KEY: 'secret-key',
      }),
    );

    await expect(
      guard.canActivate(createContext({ 'x-turnstile-token': 'bad-tok' })),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ATTESTATION_INVALID' },
    });
  });

  it('verifies Play Integrity tokens and enforces expected package name', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            valid: true,
            packageName: 'com.celineemercy.spacesync',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ valid: true, packageName: 'com.fake.clone' }),
          { status: 200 },
        ),
      );

    const guard = new AppAttestationGuard(
      createConfig({
        APP_ATTESTATION_REQUIRED: true,
        PLAY_INTEGRITY_VERIFY_URL: 'https://integrity.example.test/verify',
        PLAY_INTEGRITY_EXPECTED_PACKAGE: 'com.celineemercy.spacesync',
      }),
    );

    await expect(
      guard.canActivate(
        createContext({ 'x-play-integrity-token': 'good-integrity-tok' }),
      ),
    ).resolves.toBe(true);

    await expect(
      guard.canActivate(
        createContext({ 'x-play-integrity-token': 'wrong-pkg-tok' }),
      ),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'ATTESTATION_INVALID' },
    });
  });

  it('returns 503 when upstream attestation verification fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('timeout'));
    const guard = new AppAttestationGuard(
      createConfig({
        APP_ATTESTATION_REQUIRED: true,
        TURNSTILE_SECRET_KEY: 'secret-key',
      }),
    );

    await expect(
      guard.canActivate(createContext({ 'x-turnstile-token': 'tok-123' })),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'ATTESTATION_UNAVAILABLE' },
    });
  });
});
