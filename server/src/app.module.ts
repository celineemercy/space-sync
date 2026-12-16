import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnvironment } from './config/environment.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { RedisService } from './redis/redis.service.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AdminUsersModule } from './admin-users/admin-users.module.js';
import { AvailabilityModule } from './availability/availability.module.js';
import { ClassSchedulesModule } from './class-schedules/class-schedules.module.js';
import { RoomsModule } from './rooms/rooms.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import type { Request } from 'express';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    RedisModule,
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
        getTracker: (request) => {
          const expressRequest = request as Request;
          return expressRequest.ip ?? 'unknown';
        },
        ...(redis.client
          ? {
              storage: new RedisThrottlerStorage(redis.client),
            }
          : {}),
      }),
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    AdminUsersModule,
    AvailabilityModule,
    ClassSchedulesModule,
    RoomsModule,
    ReservationsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
