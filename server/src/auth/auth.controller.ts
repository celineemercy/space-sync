import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Optional,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ApiException } from '../common/api-exception.js';
import { IpThrottleOnly } from '../common/app-throttler.guard.js';
import { AppAttestationGuard } from './app-attestation.guard.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { DeleteAccountDto } from './dto/delete-account.dto.js';
import {
  ConfirmPasswordResetDto,
  RequestPasswordResetCodeDto,
} from './dto/password-reset.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { RegisterDto, RequestRegistrationCodeDto } from './dto/register.dto.js';
import { SetupAdminDto } from './dto/setup-admin.dto.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { CurrentUser } from './current-user.decorator.js';
import type { AuthUser } from './auth-user.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PushTokenDto } from '../notifications/push-token.dto.js';
import { WebSessionService } from './web-session.service.js';
import { PasswordResetService } from './password-reset.service.js';
import {
  CSRF_HEADER_NAME,
  extractWebSessionToken,
  formatClearSessionCookie,
  formatSessionCookie,
  hasBearerAuthorization,
  isTrustedOrigin,
} from './web-auth.utils.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly notifications: NotificationsService,
    private readonly webSessions: WebSessionService,
    @Optional() private readonly passwordReset?: PasswordResetService,
  ) {}

  @Post('login')
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  login(
    @Body() input: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.login(input, request.ip);
  }

  @Post('register/request-code')
  @HttpCode(202)
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 10, ttl: 60_000 },
  })
  requestRegistrationCode(
    @Body() input: RequestRegistrationCodeDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    if (request.get('Origin') !== undefined || request.get('Cookie'))
      this.assertTrustedOrigin(request);
    return this.auth.requestStudentCode(input.email);
  }

  @Post('register')
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  register(
    @Body() input: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.register(input);
  }

  @Post('password-reset/request-code')
  @HttpCode(202)
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 10, ttl: 60_000 },
  })
  requestPasswordResetCode(
    @Body() input: RequestPasswordResetCodeDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    if (request.get('Origin') !== undefined || request.get('Cookie'))
      this.assertTrustedOrigin(request);
    if (!this.passwordReset) {
      throw new ApiException(
        503,
        'PASSWORD_RESET_UNAVAILABLE',
        'Password reset is temporarily unavailable.',
      );
    }
    return this.passwordReset.requestCode(input.email);
  }

  @Post('password-reset/confirm')
  @HttpCode(200)
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  confirmPasswordReset(
    @Body() input: ConfirmPasswordResetDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    if (request.get('Origin') !== undefined || request.get('Cookie'))
      this.assertTrustedOrigin(request);
    if (!this.passwordReset) {
      throw new ApiException(
        503,
        'PASSWORD_RESET_UNAVAILABLE',
        'Password reset is temporarily unavailable.',
      );
    }
    return this.passwordReset.confirmReset(
      input.email,
      input.code,
      input.newPassword,
    );
  }

  @Get('admin-setup/status')
  @IpThrottleOnly()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  adminSetupStatus(@Res({ passthrough: true }) response: Response) {
    this.setNoStore(response);
    return this.auth.getAdminSetupStatus();
  }

  @Post('admin-setup')
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  setupAdmin(
    @Body() input: SetupAdminDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.setupAdmin(input, request.ip);
  }

  @Post('refresh')
  @HttpCode(200)
  @IpThrottleOnly()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  refresh(
    @Body() input: RefreshTokenDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.refreshSession(input.refreshToken);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  logout(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.logout(user);
  }

  @Patch('password')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() input: ChangePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.changePassword(user, input);
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  getProfile(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.getProfile(user);
  }

  @Patch('profile')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Body() input: UpdateProfileDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    return this.auth.updateProfile(user, input);
  }

  @Delete('account')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async deleteAccount(
    @CurrentUser() user: AuthUser,
    @Body() input: DeleteAccountDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    const result = await this.auth.deleteAccount(user, input.password);
    if (user.authType === 'web') {
      response.setHeader(
        'Set-Cookie',
        formatClearSessionCookie(this.webSessions.cookieSecure),
      );
    }
    return result;
  }

  @Post('web/login')
  @HttpCode(200)
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  async webLogin(
    @Body() input: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    this.assertTrustedOrigin(request);
    if (hasBearerAuthorization(request)) {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Do not send a Bearer token to web session endpoints.',
      );
    }

    const user = await this.auth.verifyCredentials(input, request.ip);
    const previousToken = extractWebSessionToken(
      request,
      this.webSessions.cookieSecure,
    );
    if (previousToken) {
      await this.webSessions.revoke(previousToken);
    }

    const session = await this.webSessions.create(user);
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(
        session.rawToken,
        session.maxAgeSeconds,
        this.webSessions.cookieSecure,
      ),
    );
    return {
      user: session.user,
      expiresAt: session.expiresAt.toISOString(),
      csrfToken: session.csrfToken,
    };
  }

  @Post('web/register')
  @UseGuards(AppAttestationGuard)
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  async webRegister(
    @Body() input: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    this.assertTrustedOrigin(request);
    if (hasBearerAuthorization(request)) {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Do not send a Bearer token to web session endpoints.',
      );
    }

    const user = await this.auth.createStudent(input);
    const previousToken = extractWebSessionToken(
      request,
      this.webSessions.cookieSecure,
    );
    if (previousToken) {
      await this.webSessions.revoke(previousToken);
    }

    const session = await this.webSessions.create(user);
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(
        session.rawToken,
        session.maxAgeSeconds,
        this.webSessions.cookieSecure,
      ),
    );
    return {
      user: session.user,
      expiresAt: session.expiresAt.toISOString(),
      csrfToken: session.csrfToken,
    };
  }

  @Post('web/admin-setup')
  @IpThrottleOnly()
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    'ip-burst': { limit: 15, ttl: 60_000 },
  })
  async webSetupAdmin(
    @Body() input: SetupAdminDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    this.assertTrustedOrigin(request);
    if (hasBearerAuthorization(request)) {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Do not send a Bearer token to web session endpoints.',
      );
    }

    const user = await this.auth.createFirstAdmin(input, request.ip);
    const previousToken = extractWebSessionToken(
      request,
      this.webSessions.cookieSecure,
    );
    if (previousToken) {
      await this.webSessions.revoke(previousToken);
    }

    const session = await this.webSessions.create(user);
    response.setHeader(
      'Set-Cookie',
      formatSessionCookie(
        session.rawToken,
        session.maxAgeSeconds,
        this.webSessions.cookieSecure,
      ),
    );
    return {
      user: session.user,
      expiresAt: session.expiresAt.toISOString(),
      csrfToken: session.csrfToken,
    };
  }

  @Get('web/session')
  async webSession(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    response.setHeader('Vary', 'Cookie, Origin');
    const rawToken = extractWebSessionToken(
      request,
      this.webSessions.cookieSecure,
    );
    if (hasBearerAuthorization(request)) {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Provide either a Bearer token or a web session cookie, not both.',
      );
    }
    if (!rawToken) {
      throw new ApiException(
        401,
        'SESSION_INVALID',
        'Your session has expired. Please sign in again.',
      );
    }

    const session = await this.webSessions.resolve(rawToken);
    if (!session) {
      throw new ApiException(
        401,
        'SESSION_INVALID',
        'Your session has expired. Please sign in again.',
      );
    }

    return {
      user: session.user,
      expiresAt: session.expiresAt.toISOString(),
      csrfToken: session.csrfToken,
    };
  }

  @Post('web/logout')
  @HttpCode(200)
  async webLogout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.setNoStore(response);
    this.assertTrustedOrigin(request);
    const rawToken = extractWebSessionToken(
      request,
      this.webSessions.cookieSecure,
    );
    if (hasBearerAuthorization(request)) {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Do not send a Bearer token to web session endpoints.',
      );
    }

    if (rawToken) {
      const activeSession = await this.webSessions.resolve(rawToken);
      if (activeSession) {
        const csrfHeader = request.get(CSRF_HEADER_NAME);
        if (
          !this.webSessions.verifyCsrfToken(activeSession.csrfToken, csrfHeader)
        ) {
          throw new ApiException(
            403,
            'INVALID_CSRF_TOKEN',
            'Invalid or missing CSRF token.',
          );
        }
      }
      await this.webSessions.revoke(rawToken);
    }

    response.setHeader(
      'Set-Cookie',
      formatClearSessionCookie(this.webSessions.cookieSecure),
    );
    return { ok: true };
  }

  @Post('push-token')
  @UseGuards(JwtAuthGuard)
  registerPush(@CurrentUser() user: AuthUser, @Body() input: PushTokenDto) {
    return this.notifications.register(user, input.token);
  }

  @Delete('push-token')
  @UseGuards(JwtAuthGuard)
  removePush(@CurrentUser() user: AuthUser, @Body() input: PushTokenDto) {
    return this.notifications.remove(user, input.token);
  }

  private assertTrustedOrigin(request: Request) {
    if (!isTrustedOrigin(request, this.webSessions.allowedOrigins)) {
      throw new ApiException(
        403,
        'INVALID_ORIGIN',
        'Request origin is not allowed.',
      );
    }
  }

  private setNoStore(response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
  }
}
