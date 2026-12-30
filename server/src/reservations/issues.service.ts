import { Injectable } from '@nestjs/common';
import { unlink } from 'node:fs/promises';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/auth-user.js';
import { ApiException } from '../common/api-exception.js';
import { DocumentsService } from './documents.service.js';
import type {
  CreateFacilityIssueDto,
  UpdateFacilityIssueDto,
  ListFacilityIssuesDto,
} from './dto/facility-issue.dto.js';

const include = {
  room: { select: { id: true, code: true, name: true, location: true } },
  updates: {
    orderBy: { createdAt: 'asc' as const },
    select: { id: true, status: true, note: true, createdAt: true },
  },
} as const;
type Issue = Awaited<ReturnType<IssuesService['find']>>;
@Injectable()
export class IssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly documents: DocumentsService,
  ) {}
  private dto(issue: Issue) {
    const { photoKey: _key, photoMime, photoName, photoSize, ...rest } = issue;
    return {
      ...rest,
      photo: photoMime
        ? { name: photoName, mime: photoMime, size: photoSize }
        : null,
    };
  }
  async find(user: AuthUser, id: string) {
    const item = await this.prisma.facilityIssue.findFirst({
      where: {
        id,
        ...(user.role === 'ADMIN' ? {} : { reporterId: user.userId }),
      },
      include,
    });
    if (!item)
      throw new ApiException(
        404,
        'ISSUE_NOT_FOUND',
        'Laporan tidak ditemukan.',
      );
    return item;
  }
  async detail(user: AuthUser, id: string) {
    return this.dto(await this.find(user, id));
  }
  async list(user: AuthUser, query: ListFacilityIssuesDto, cursor?: string) {
    const scopeWhere = user.role === 'ADMIN' ? {} : { reporterId: user.userId };
    const effectiveCursor = cursor ?? query.cursor;
    const anchor = effectiveCursor
      ? await this.prisma.facilityIssue.findFirst({
          where: { id: effectiveCursor, ...scopeWhere },
          select: { id: true, createdAt: true },
        })
      : null;
    if (effectiveCursor && !anchor) {
      throw new ApiException(400, 'INVALID_CURSOR', 'Invalid issue cursor.');
    }
    const items = await this.prisma.facilityIssue.findMany({
      where: {
        ...scopeWhere,
        ...(query.status ? { status: query.status } : {}),
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 31,
    });
    return {
      items: items.slice(0, 30).map((item) => this.dto(item)),
      nextCursor: items.length > 30 ? items[29].id : null,
    };
  }
  async create(
    user: AuthUser,
    input: CreateFacilityIssueDto,
    photo?: Express.Multer.File,
  ) {
    let saved: Awaited<ReturnType<DocumentsService['save']>> | undefined;
    try {
      if (user.role !== 'STUDENT')
        throw new ApiException(
          403,
          'STUDENT_REQUIRED',
          'Akses mahasiswa diperlukan.',
        );
      if (!(await this.prisma.room.findUnique({ where: { id: input.roomId } })))
        throw new ApiException(
          404,
          'ROOM_NOT_FOUND',
          'Ruangan tidak ditemukan.',
        );
      if (photo) {
        if (photo.size > 5 * 1024 * 1024)
          throw new ApiException(400, 'INVALID_PHOTO', 'Foto maksimum 5 MB.');
        const mime = await this.documents.validate(photo);
        if (!['image/jpeg', 'image/png'].includes(mime))
          throw new ApiException(
            400,
            'INVALID_PHOTO',
            'Gunakan foto JPG atau PNG.',
          );
        saved = await this.documents.save(photo, mime);
      }
      const issue = await this.prisma.facilityIssue.create({
        data: {
          roomId: input.roomId,
          reporterId: user.userId,
          description: input.description,
          ...(saved
            ? {
                photoKey: saved.documentKey,
                photoName: saved.documentName,
                photoMime: saved.documentMime,
                photoSize: saved.documentSize,
              }
            : {}),
          updates: { create: { actorId: user.userId, status: 'NEW' } },
        },
        include,
      });
      return this.dto(issue);
    } catch (error) {
      if (saved) await this.documents.remove(saved.documentKey);
      throw error;
    } finally {
      if (photo?.path) await unlink(photo.path).catch(() => undefined);
    }
  }
  async update(user: AuthUser, id: string, input: UpdateFacilityIssueDto) {
    if (user.role !== 'ADMIN')
      throw new ApiException(403, 'ADMIN_REQUIRED', 'Akses admin diperlukan.');
    if (input.status === 'REJECTED' && !input.note?.trim())
      throw new ApiException(
        400,
        'REASON_REQUIRED',
        'Alasan penolakan wajib diisi.',
      );
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "FacilityIssue" WHERE "id" = ${id} FOR UPDATE`;
      const issue = await tx.facilityIssue.findUnique({ where: { id } });
      if (!issue)
        throw new ApiException(
          404,
          'ISSUE_NOT_FOUND',
          'Laporan tidak ditemukan.',
        );
      const allowed: Record<string, string[]> = {
        NEW: ['IN_PROGRESS', 'REJECTED'],
        IN_PROGRESS: ['RESOLVED', 'REJECTED'],
      };
      if (!allowed[issue.status]?.includes(input.status))
        throw new ApiException(
          409,
          'INVALID_ISSUE_TRANSITION',
          'Status laporan sudah berubah atau sudah ditutup.',
        );
      return this.dto(
        await tx.facilityIssue.update({
          where: { id },
          data: {
            status: input.status,
            updates: {
              create: {
                status: input.status,
                actorId: user.userId,
                note: input.note?.trim() || null,
              },
            },
          },
          include,
        }),
      );
    });
  }
  async photo(user: AuthUser, id: string) {
    const issue = await this.find(user, id);
    if (!issue.photoKey || !issue.photoMime)
      throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Foto tidak ditemukan.');
    try {
      return {
        ...(await this.documents.openStream(issue.photoKey)),
        mime: issue.photoMime,
        name: issue.photoName,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Foto tidak ditemukan.');
      }
      throw error;
    }
  }
}
