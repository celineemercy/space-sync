import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { jwtExpirationSeconds } from '../config/environment.js';
import { AdminGuard } from './admin.guard.js';
import { AppAttestationGuard } from './app-attestation.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { JwtStrategy } from './jwt.strategy.js';
import { TokenRevocationService } from './token-revocation.service.js';
import { WebSessionService } from './web-session.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { StudentRegistrationService } from './student-registration.service.js';
import { PasswordResetService } from './password-reset.service.js';

@Module({
  imports: [
    NotificationsModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          algorithm: 'HS256',
          expiresIn: jwtExpirationSeconds(
            config.getOrThrow<string>('JWT_EXPIRES_IN'),
          ),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    StudentRegistrationService,
    PasswordResetService,
    JwtStrategy,
    JwtAuthGuard,
    AdminGuard,
    AppAttestationGuard,
    WebSessionService,
    TokenRevocationService,
  ],
  exports: [
    JwtAuthGuard,
    AdminGuard,
    AppAttestationGuard,
    WebSessionService,
    TokenRevocationService,
    PassportModule,
  ],
})
export class AuthModule {}
