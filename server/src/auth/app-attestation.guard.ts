import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { ApiException } from '../common/api-exception.js';

const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 5_000;

@Injectable()
export class AppAttestationGuard implements CanActivate {
  private readonly logger = new Logger(AppAttestationGuard.name);

  constructor(@Optional() private readonly config?: ConfigService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required =
      this.config?.get<boolean>('APP_ATTESTATION_REQUIRED') ?? false;
    if (!required) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const turnstileToken = this.readHeader(request, 'x-turnstile-token');
    const playIntegrityToken = this.readHeader(
      request,
      'x-play-integrity-token',
    );

    if (turnstileToken) {
      await this.verifyTurnstile(turnstileToken, request.ip);
      return true;
    }

    if (playIntegrityToken) {
      await this.verifyPlayIntegrity(playIntegrityToken);
      return true;
    }

    throw new ApiException(
      403,
      'ATTESTATION_REQUIRED',
      'Client attestation token is required for this request.',
    );
  }

  private readHeader(request: Request, name: string): string | null {
    const raw = request.headers[name];
    if (Array.isArray(raw)) {
      return raw[0]?.trim() || null;
    }
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  }

  private async verifyTurnstile(token: string, ip?: string): Promise<void> {
    const secret = this.config?.get<string>('TURNSTILE_SECRET_KEY')?.trim();
    if (!secret) {
      throw new ApiException(
        403,
        'ATTESTATION_INVALID',
        'Turnstile attestation is not enabled on this server.',
      );
    }

    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);

    let payload: { success?: boolean };
    try {
      const response = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      payload = (await response.json()) as { success?: boolean };
    } catch (error) {
      this.logger.warn(
        `Turnstile verification failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      throw new ApiException(
        503,
        'ATTESTATION_UNAVAILABLE',
        'Unable to verify client attestation right now. Please try again.',
      );
    }

    if (!payload.success) {
      throw new ApiException(
        403,
        'ATTESTATION_INVALID',
        'Client attestation verification failed.',
      );
    }
  }

  private async verifyPlayIntegrity(token: string): Promise<void> {
    const verifyUrl = this.config
      ?.get<string>('PLAY_INTEGRITY_VERIFY_URL')
      ?.trim();
    if (!verifyUrl) {
      throw new ApiException(
        403,
        'ATTESTATION_INVALID',
        'Play Integrity verification is not configured on this server.',
      );
    }

    const expectedPackage = this.config
      ?.get<string>('PLAY_INTEGRITY_EXPECTED_PACKAGE')
      ?.trim();
    const verifyBearer = this.config
      ?.get<string>('PLAY_INTEGRITY_VERIFY_TOKEN')
      ?.trim();

    let payload: { valid?: boolean; packageName?: string };
    try {
      const response = await fetch(verifyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(verifyBearer ? { Authorization: `Bearer ${verifyBearer}` } : {}),
        },
        body: JSON.stringify({
          integrityToken: token,
          ...(expectedPackage ? { expectedPackageName: expectedPackage } : {}),
        }),
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      payload = (await response.json()) as {
        valid?: boolean;
        packageName?: string;
      };
    } catch (error) {
      this.logger.warn(
        `Play Integrity verification failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      throw new ApiException(
        503,
        'ATTESTATION_UNAVAILABLE',
        'Unable to verify device integrity right now. Please try again.',
      );
    }

    if (
      !payload.valid ||
      (expectedPackage &&
        payload.packageName &&
        payload.packageName !== expectedPackage)
    ) {
      throw new ApiException(
        403,
        'ATTESTATION_INVALID',
        'Device integrity verification failed.',
      );
    }
  }
}
