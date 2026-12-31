import { Injectable, Logger, Optional } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import type { AuthUser } from '../auth/auth-user.js';
import { authUserCacheKey } from '../auth/jwt.strategy.js';
import { ADMIN_USER_LOCK_KEY } from '../common/admin-lock.js';
import { ApiException } from '../common/api-exception.js';
import { UserRole } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CacheService } from '../redis/cache.service.js';
import { AuditLogService } from '../audit/audit-log.module.js';
import type {
  CreateAdminUserDto,
  ListAdminUsersDto,
  ResetUserPasswordDto,
  UpdateUserRoleDto,
} from './dto/admin-user.dto.js';

const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

function toAdminUserDto(user: {
  id: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

@Injectable()
export class AdminUsersService {
  private readonly logger = new Logger(AdminUsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly audit?: AuditLogService,
  ) {}

  private assertAdmin(actor: AuthUser) {
    if (actor.role !== 'ADMIN') {
      throw new ApiException(403, 'ADMIN_REQUIRED', 'Admin access required.');
    }
  }

  async list(actor: AuthUser, query: ListAdminUsersDto) {
    this.assertAdmin(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = {
      ...(query.role ? { role: query.role as UserRole } : {}),
      ...(query.search
        ? { email: { contains: query.search, mode: 'insensitive' as const } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: { id: true, email: true, role: true, createdAt: true },
        orderBy: [{ role: 'asc' }, { email: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: items.map(toAdminUserDto),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  }

  async createAdmin(actor: AuthUser, input: CreateAdminUserDto) {
    this.assertAdmin(actor);
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hash(input.password, ARGON2_OPTIONS);
    try {
      const created = await this.prisma.user.create({
        data: { email, passwordHash, role: UserRole.ADMIN },
        select: { id: true, email: true, role: true, createdAt: true },
      });
      this.logger.log(
        JSON.stringify({
          event: 'admin_user_created',
          actorId: actor.userId,
          targetId: created.id,
        }),
      );
      await this.audit?.record({
        actorId: actor.userId,
        action: 'admin_user_created',
        targetType: 'User',
        targetId: created.id,
      });
      return toAdminUserDto(created);
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          409,
          'EMAIL_IN_USE',
          'An account with this email already exists.',
        );
      }
      throw error;
    }
  }

  async updateRole(
    actor: AuthUser,
    targetUserId: string,
    input: UpdateUserRoleDto,
  ) {
    this.assertAdmin(actor);
    if (targetUserId === actor.userId && input.role !== 'ADMIN') {
      throw new ApiException(
        409,
        'CANNOT_DEMOTE_SELF',
        'You cannot remove admin access from your own account.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ADMIN_USER_LOCK_KEY})`;
      const existing = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, email: true, role: true, createdAt: true },
      });
      if (!existing) {
        throw new ApiException(404, 'USER_NOT_FOUND', 'Account not found.');
      }
      if (
        existing.role === UserRole.ADMIN &&
        input.role !== 'ADMIN'
      ) {
        const adminCount = await tx.user.count({
          where: { role: UserRole.ADMIN },
        });
        if (adminCount <= 1) {
          throw new ApiException(
            409,
            'LAST_ADMIN_REQUIRED',
            'At least one administrator account must remain active.',
          );
        }
      }

      const roleChanged = existing.role !== (input.role as UserRole);
      const next = await tx.user.update({
        where: { id: targetUserId },
        data: {
          role: input.role as UserRole,
          ...(roleChanged ? { sessionVersion: { increment: 1 } } : {}),
        },
        select: { id: true, email: true, role: true, createdAt: true },
      });

      if (roleChanged) {
        await tx.webSession.deleteMany({ where: { userId: targetUserId } });
        if (tx.refreshToken) {
          await tx.refreshToken.updateMany({
            where: { userId: targetUserId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      }
      return next;
    });

    await this.cache?.deleteDirect(authUserCacheKey(targetUserId));

    this.logger.log(
      JSON.stringify({
        event: 'admin_role_changed',
        actorId: actor.userId,
        targetId: updated.id,
        role: updated.role,
      }),
    );
    await this.audit?.record({
      actorId: actor.userId,
      action: 'admin_role_changed',
      targetType: 'User',
      targetId: updated.id,
      metadata: { role: updated.role },
    });

    return toAdminUserDto(updated);
  }

  async resetPassword(
    actor: AuthUser,
    targetUserId: string,
    input: ResetUserPasswordDto,
  ) {
    this.assertAdmin(actor);
    if (targetUserId === actor.userId) {
      throw new ApiException(
        409,
        'USE_SELF_PASSWORD_CHANGE',
        'Use Change Password in your Account settings to update your own password.',
      );
    }
    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });
    if (!existing) {
      throw new ApiException(404, 'USER_NOT_FOUND', 'Account not found.');
    }
    const passwordHash = await hash(input.password, ARGON2_OPTIONS);
    const passwordChangedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetUserId },
        data: { passwordHash, passwordChangedAt, sessionVersion: { increment: 1 } },
      });
      await tx.webSession.deleteMany({ where: { userId: targetUserId } });
      if (tx.refreshToken) {
        await tx.refreshToken.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: passwordChangedAt },
        });
      }
    });

    await this.cache?.deleteDirect(authUserCacheKey(targetUserId));

    this.logger.log(
      JSON.stringify({
        event: 'admin_password_reset',
        actorId: actor.userId,
        targetId: targetUserId,
      }),
    );
    await this.audit?.record({
      actorId: actor.userId,
      action: 'admin_password_reset',
      targetType: 'User',
      targetId: targetUserId,
    });
    return { updated: true, id: targetUserId };
  }
}
