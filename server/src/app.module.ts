import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { validateEnvironment } from './config/environment.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { StorageModule } from './storage/storage-adapter.js';
import { JobsModule } from './jobs/jobs.module.js';
import { AuditLogModule } from './audit/audit-log.module.js';
import { MetricsModule } from './metrics/metrics.module.js';
import { RedisService } from './redis/redis.service.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AdminUsersModule } from './admin-users/admin-users.module.js';
import { AvailabilityModule } from './availability/availability.module.js';
import { ClassSchedulesModule } from './class-schedules/class-schedules.module.js';
import { RoomsModule } from './rooms/rooms.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { AppThrottlerGuard } from './common/app-throttler.guard.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    RedisModule,
    ThrottlerModule.forRootAsync({
      imports: [RedisModule, ConfigModule],
      inject: [RedisService, ConfigService],
      useFactory: (redis: RedisService, config: ConfigService) => ({
        throttlers: [
          { name: 'default', ttl: 60_000, limit: 120 },
          { name: 'ip-burst', ttl: 60_000, limit: 2_000 },
        ],
        ...(redis.client
          ? {
              storage: new RedisThrottlerStorage(redis.client, {
                failOpenKeyPrefix: config.get<boolean>('THROTTLER_FAIL_OPEN_READS')
                  ? 'read:'
                  : undefined,
              }),
            }
          : {}),
      }),
    }),
    PrismaModule,
    StorageModule,
    JobsModule,
    AuditLogModule,
    MetricsModule,
    HealthModule,
    AuthModule,
    AdminUsersModule,
    AvailabilityModule,
    ClassSchedulesModule,
    RoomsModule,
    ReservationsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class AppModule {}
