import { Module } from '@nestjs/common';
import { AppConfigController } from './app-config.controller.js';
import { HealthController } from './health.controller.js';

@Module({ controllers: [HealthController, AppConfigController] })
export class HealthModule {}
