import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.js';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AvailabilityService } from './availability.service.js';
import {
  AlternativeQueryDto,
  AvailabilityPagedQueryDto,
  AvailabilityQueryDto,
} from './dto/availability-query.dto.js';

@Controller('rooms')
@UseGuards(JwtAuthGuard)
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get('alternatives')
  alternatives(
    @CurrentUser() user: AuthUser,
    @Query() query: AlternativeQueryDto,
  ) {
    return this.availability.alternatives(user, query);
  }

  @Get('availability')
  search(@Query() query: AvailabilityQueryDto) {
    return this.availability.search(query);
  }

  @Get('availability/paged')
  searchPaged(@Query() query: AvailabilityPagedQueryDto) {
    return this.availability.searchPaged(query);
  }
}
