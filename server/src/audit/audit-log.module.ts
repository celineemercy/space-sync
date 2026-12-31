import {
  Controller,
  Get,
  Global,
  Injectable,
  Logger,
  Module,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ApiException } from '../common/api-exception.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export type AuditRecordInput = {
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
};

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditRecordInput): Promise<void> {
    if (typeof this.prisma.auditLog?.create !== 'function') return;
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId,
          ...(input.metadata
            ? { metadata: input.metadata as Prisma.InputJsonValue }
            : {}),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Audit log write failed (${input.action}): ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  async list(options: {
    page?: string;
    limit?: string;
    action?: string;
    targetType?: string;
  }) {
    const parsedPage = Number(options.page ?? 1);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 100) {
      throw new ApiException(400, 'INVALID_PAGE', 'Invalid page.');
    }
    const parsedLimit = Number(options.limit ?? 30);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw new ApiException(400, 'INVALID_LIMIT', 'Invalid page size.');
    }
    const where = {
      ...(options.action?.trim() ? { action: options.action.trim() } : {}),
      ...(options.targetType?.trim()
        ? { targetType: options.targetType.trim() }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (parsedPage - 1) * parsedLimit,
        take: parsedLimit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      items: items.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      page: parsedPage,
      limit: parsedLimit,
    };
  }
}

@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AuditLogController {
  constructor(private readonly audit: AuditLogService) {}

  @Get()
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('action') action?: string,
    @Query('targetType') targetType?: string,
  ) {
    return this.audit.list({ page, limit, action, targetType });
  }
}

@Global()
@Module({
  imports: [AuthModule],
  controllers: [AuditLogController],
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditLogModule {}
