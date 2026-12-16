import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AdminGuard } from '../auth/admin.guard.js';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AdminUsersService } from './admin-users.service.js';
import {
  CreateAdminUserDto,
  ListAdminUsersDto,
  ResetUserPasswordDto,
  UpdateUserRoleDto,
} from './dto/admin-user.dto.js';

@Controller('admin/users')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminUsersController {
  constructor(private readonly adminUsers: AdminUsersService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query() query: ListAdminUsersDto) {
    return this.adminUsers.list(actor, query);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createAdmin(
    @CurrentUser() actor: AuthUser,
    @Body() input: CreateAdminUserDto,
  ) {
    return this.adminUsers.createAdmin(actor, input);
  }

  @Patch(':userId/role')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  updateRole(
    @CurrentUser() actor: AuthUser,
    @Param('userId') userId: string,
    @Body() input: UpdateUserRoleDto,
  ) {
    return this.adminUsers.updateRole(actor, userId, input);
  }

  @Patch(':userId/password')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resetPassword(
    @CurrentUser() actor: AuthUser,
    @Param('userId') userId: string,
    @Body() input: ResetUserPasswordDto,
  ) {
    return this.adminUsers.resetPassword(actor, userId, input);
  }
}
