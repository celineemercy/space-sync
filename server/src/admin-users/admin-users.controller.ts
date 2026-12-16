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
  createAdmin(
    @CurrentUser() actor: AuthUser,
    @Body() input: CreateAdminUserDto,
  ) {
    return this.adminUsers.createAdmin(actor, input);
  }

  @Patch(':userId/role')
  updateRole(
    @CurrentUser() actor: AuthUser,
    @Param('userId') userId: string,
    @Body() input: UpdateUserRoleDto,
  ) {
    return this.adminUsers.updateRole(actor, userId, input);
  }

  @Patch(':userId/password')
  resetPassword(
    @CurrentUser() actor: AuthUser,
    @Param('userId') userId: string,
    @Body() input: ResetUserPasswordDto,
  ) {
    return this.adminUsers.resetPassword(actor, userId, input);
  }
}
