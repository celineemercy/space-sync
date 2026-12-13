import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnvironment } from './config/environment.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AvailabilityModule } from './availability/availability.module.js';
import { RoomsModule } from './rooms/rooms.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import type { Request } from 'express';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
        getTracker: (request) => {
          const expressRequest = request as Request;
          return config.get('NODE_ENV') === 'production'
            ? (expressRequest.get('x-real-ip') ?? expressRequest.ip ?? 'unknown')
            : (expressRequest.ip ?? 'unknown');
        },
        ...(config.get<string>('REDIS_URL')
          ? {
              storage: new RedisThrottlerStorage(
                config.getOrThrow<string>('REDIS_URL'),
              ),
            }
          : {}),
      }),
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    AvailabilityModule,
    RoomsModule,
    ReservationsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
