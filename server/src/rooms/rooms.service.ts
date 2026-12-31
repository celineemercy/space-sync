import { blockOverlap, offerOverlap, occupiedEnd } from '../common/room-workflows.js';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { unlink } from 'node:fs/promises';
import type { AuthUser } from '../auth/auth-user.js';
import { ApiException } from '../common/api-exception.js';
import { campusDay, campusTimeZone } from '../common/campus-date.js';
import {
  ReservationStatus,
  RoomStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CacheService } from '../redis/cache.service.js';
import type { CreateRoomDto } from './dto/create-room.dto.js';
import type { ListRoomsDto, ListRoomsPagedDto } from './dto/list-rooms.dto.js';
import {
  MAX_IMAGES_PER_ROOM,
  type ReorderRoomImagesDto,
  type UpdateRoomImageDto,
  type UploadRoomImageDto,
} from './dto/room-image.dto.js';
import type { UpdateRoomDto } from './dto/update-room.dto.js';
import { RoomImagesService } from './room-images.service.js';
import {
  roomDetailInclude,
  roomSummaryInclude,
  toRoomDto,
} from './room.mapper.js';

function normalizeFacilityNames(names?: string[]): string[] {
  if (!names) return [];
  const seen = new Map<string, string>();
  for (const raw of names) {
    const trimmed = raw.trim().slice(0, 64);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) seen.set(key, trimmed);
  }
  return [...seen.values()];
}

function isUniqueConstraintError(error: unknown, field?: string): boolean {
  const err = error as { code?: string; meta?: { target?: unknown } } | null;
  if (err?.code !== 'P2002') return false;
  if (!field) return true;
  const target = err.meta?.target;
  if (Array.isArray(target)) return target.includes(field);
  if (typeof target === 'string') return target.includes(field);
  return true;
}

@Injectable()
export class RoomsService {
  private readonly logger = new Logger(RoomsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly images?: RoomImagesService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private async resolveFacilities(
    tx: {
      facility: {
        findFirst?: (args: {
          where: { name: { equals: string; mode: 'insensitive' } };
        }) => Promise<{ id: string; name: string } | null>;
        upsert: (args: {
          where: { name: string };
          create: { name: string };
          update: Record<string, never>;
        }) => Promise<{ id: string; name: string }>;
      };
    },
    names: string[],
  ): Promise<Array<{ id: string; name: string }>> {
    const records: Array<{ id: string; name: string }> = [];
    for (const name of names) {
      const existing = tx.facility.findFirst
        ? await tx.facility.findFirst({
            where: { name: { equals: name, mode: 'insensitive' } },
          })
        : null;
      if (existing) {
        records.push(existing);
        continue;
      }
      try {
        records.push(
          await tx.facility.upsert({
            where: { name },
            create: { name },
            update: {},
          }),
        );
      } catch (error) {
        if (!isUniqueConstraintError(error) || !tx.facility.findFirst) {
          throw error;
        }
        const raced = await tx.facility.findFirst({
          where: { name: { equals: name, mode: 'insensitive' } },
        });
        if (!raced) throw error;
        records.push(raced);
      }
    }
    return records;
  }

  private assertAdmin(user: AuthUser) {
    if (user.role !== 'ADMIN') {
      throw new ApiException(403, 'ADMIN_REQUIRED', 'Admin access required.');
    }
  }

  private buildWhere(filters: ListRoomsDto) {
    const facilityIds = [...new Set(filters.facilityIds ?? [])];
    return {
      ...(filters.minCapacity
        ? { capacity: { gte: filters.minCapacity } }
        : {}),
      ...(facilityIds.length
        ? {
            AND: facilityIds.map((facilityId) => ({
              roomFacilities: { some: { facilityId } },
            })),
          }
        : {}),
    };
  }

  async list(filters: ListRoomsDto) {
    const rooms = await this.prisma.room.findMany({
      where: this.buildWhere(filters),
      include: roomSummaryInclude,
      orderBy: { code: 'asc' },
      take: 200,
    });
    return rooms.map(toRoomDto);
  }

  async listPaged(filters: ListRoomsPagedDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const where = this.buildWhere(filters);
    const [rooms, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        include: roomSummaryInclude,
        orderBy: { code: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.room.count({ where }),
    ]);
    return {
      items: rooms.map(toRoomDto),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  }

  async listFacilities() {
    return this.prisma.facility.findMany({
      orderBy: { name: 'asc' },
      take: 100,
    });
  }

  async detail(roomId: string) {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      include: roomDetailInclude,
    });
    if (!room) {
      throw new ApiException(
        404,
        'ROOM_NOT_FOUND',
        'The requested room does not exist.',
      );
    }
    return toRoomDto(room);
  }

  async create(user: AuthUser, input: CreateRoomDto) {
    this.assertAdmin(user);
    const existing = await this.prisma.room.findUnique({
      where: { code: input.code },
      select: { id: true },
    });
    if (existing) {
      throw new ApiException(
        409,
        'ROOM_CODE_EXISTS',
        `A room with code ${input.code} already exists.`,
      );
    }

    const facilityNames = normalizeFacilityNames(input.facilityNames);
    const status = (input.status ?? 'ACTIVE') as RoomStatus;
    const statusNote =
      status === RoomStatus.ACTIVE ? null : (input.statusNote?.trim() || null);
    const preResolvedFacilities =
      facilityNames.length && this.prisma.facility
        ? await this.resolveFacilities(this.prisma, facilityNames)
        : undefined;

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const facilityRecords =
          preResolvedFacilities ?? (await this.resolveFacilities(tx, facilityNames));

        return tx.room.create({
          data: {
            code: input.code,
            name: input.name,
            location: input.location,
            capacity: input.capacity,
            description: input.description?.trim() || null,
            status,
            statusNote,
            ...(input.requiresApproval !== undefined
              ? { requiresApproval: input.requiresApproval }
              : {}),
            ...(input.autoApproveMaxMinutes !== undefined
              ? { autoApproveMaxMinutes: input.autoApproveMaxMinutes }
              : {}),
            ...(facilityRecords.length
              ? {
                  roomFacilities: {
                    create: facilityRecords.map((facility) => ({
                      facilityId: facility.id,
                    })),
                  },
                }
              : {}),
          },
          include: roomDetailInclude,
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error, 'code')) {
        throw new ApiException(
          409,
          'ROOM_CODE_EXISTS',
          `A room with code ${input.code} already exists.`,
        );
      }
      throw error;
    }

    await this.cache?.bumpVersion('availability');
    return toRoomDto(created);
  }

  async update(user: AuthUser, roomId: string, input: UpdateRoomDto) {
    this.assertAdmin(user);
    const existing = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, code: true, status: true },
    });
    if (!existing) {
      throw new ApiException(
        404,
        'ROOM_NOT_FOUND',
        'The requested room does not exist.',
      );
    }
    if (input.code && input.code !== existing.code) {
      const duplicate = await this.prisma.room.findUnique({
        where: { code: input.code },
        select: { id: true },
      });
      if (duplicate) {
        throw new ApiException(
          409,
          'ROOM_CODE_EXISTS',
          `A room with code ${input.code} already exists.`,
        );
      }
    }

    const nextStatus = (input.status ?? existing.status) as RoomStatus;
    const nextStatusNote =
      nextStatus === RoomStatus.ACTIVE
        ? null
        : input.statusNote !== undefined
          ? input.statusNote?.trim() || null
          : undefined;

    const preResolvedUpdateFacilityIds =
      input.facilityNames !== undefined && this.prisma.facility
        ? (
            await this.resolveFacilities(
              this.prisma,
              normalizeFacilityNames(input.facilityNames),
            )
          ).map((record) => record.id)
        : undefined;

    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        let facilityIds: string[] | undefined;
        if (input.facilityNames !== undefined) {
          if (preResolvedUpdateFacilityIds !== undefined) {
            facilityIds = preResolvedUpdateFacilityIds;
          } else {
            const names = normalizeFacilityNames(input.facilityNames);
            const records = await this.resolveFacilities(tx, names);
            facilityIds = records.map((record) => record.id);
          }
          await tx.roomFacility.deleteMany({ where: { roomId } });
        }

        return tx.room.update({
          where: { id: roomId },
          data: {
            ...(input.code !== undefined ? { code: input.code } : {}),
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.location !== undefined ? { location: input.location } : {}),
            ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
            ...(input.description !== undefined
              ? { description: input.description?.trim() || null }
              : {}),
            ...(input.status !== undefined ? { status: nextStatus } : {}),
            ...(nextStatusNote !== undefined ? { statusNote: nextStatusNote } : {}),
            ...(input.requiresApproval !== undefined
              ? { requiresApproval: input.requiresApproval }
              : {}),
            ...(input.autoApproveMaxMinutes !== undefined
              ? { autoApproveMaxMinutes: input.autoApproveMaxMinutes }
              : {}),
            ...(facilityIds?.length
              ? {
                  roomFacilities: {
                    create: facilityIds.map((facilityId) => ({ facilityId })),
                  },
                }
              : {}),
          },
          include: roomDetailInclude,
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error, 'code')) {
        throw new ApiException(
          409,
          'ROOM_CODE_EXISTS',
          `A room with code ${input.code ?? existing.code} already exists.`,
        );
      }
      throw error;
    }

    const now = new Date();
    const affectedUpcomingReservations =
      nextStatus !== RoomStatus.ACTIVE
        ? await this.prisma.reservation.count({
            where: {
              roomId,
              endsAt: { gt: now },
              OR: [
                { status: ReservationStatus.CONFIRMED },
                {
                  status: ReservationStatus.PENDING,
                  pendingExpiresAt: { gt: now },
                },
              ],
            },
          })
        : 0;

    await this.cache?.bumpVersion('availability');
    return {
      ...toRoomDto(updated),
      affectedUpcomingReservations,
    };
  }

  private async batchUpdateSortOrder(
    tx: {
      $executeRaw?: (
        query: TemplateStringsArray,
        ...values: unknown[]
      ) => Promise<unknown>;
      roomImage: {
        update: (args: {
          where: { id: string };
          data: { sortOrder: number };
        }) => Promise<unknown>;
      };
    },
    roomId: string,
    orderedIds: string[],
  ) {
    if (!orderedIds.length) return;
    if (typeof tx.$executeRaw === 'function') {
      const ordinals = orderedIds.map((_, idx) => idx);
      await tx.$executeRaw`
        UPDATE "RoomImage" AS r
        SET "sortOrder" = v.ord, "updatedAt" = NOW()
        FROM unnest(${orderedIds}::text[], ${ordinals}::int[]) AS v(id, ord)
        WHERE r."id" = v.id AND r."roomId" = ${roomId}
      `;
      return;
    }
    for (let index = 0; index < orderedIds.length; index++) {
      await tx.roomImage.update({
        where: { id: orderedIds[index] },
        data: { sortOrder: index },
      });
    }
  }

  async uploadPreview(
    user: AuthUser,
    roomId: string,
    file?: Express.Multer.File,
  ) {
    this.assertAdmin(user);
    if (!this.images) {
      throw new ApiException(500, 'IMAGE_STORAGE_UNAVAILABLE', 'Room image storage is unavailable.');
    }
    let savedKey: string | null = null;
    try {
      const saved = await this.images.save(file!);
      savedKey = saved.imageKey;

      const { updated, previousImageKey } = await this.prisma.$transaction(
        async (tx) => {
          const lockedRows = await tx.$queryRaw<
            Array<{ id: string; imageKey: string | null }>
          >`SELECT "id", "imageKey" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
          const locked = lockedRows[0];
          if (!locked) {
            throw new ApiException(
              404,
              'ROOM_NOT_FOUND',
              'The requested room does not exist.',
            );
          }

          let keyToDelete: string | null = locked.imageKey;
          if (tx.roomImage) {
            const currentCover = await tx.roomImage.findFirst({
              where: { roomId, isCover: true },
              select: { id: true, imageKey: true },
            });
            if (currentCover) {
              keyToDelete = currentCover.imageKey;
              await tx.roomImage.update({
                where: { id: currentCover.id },
                data: {
                  imageKey: saved.imageKey,
                  imageMime: saved.imageMime,
                  updatedAt: saved.imageUpdatedAt,
                },
              });
            } else {
              const existingCount = await tx.roomImage.count({
                where: { roomId },
              });
              if (existingCount >= MAX_IMAGES_PER_ROOM) {
                throw new ApiException(
                  400,
                  'ROOM_IMAGE_LIMIT',
                  `A room can have at most ${MAX_IMAGES_PER_ROOM} photos.`,
                );
              }
              await tx.roomImage.create({
                data: {
                  roomId,
                  imageKey: saved.imageKey,
                  imageMime: saved.imageMime,
                  sortOrder: 0,
                  isCover: true,
                },
              });
              if (keyToDelete) {
                const stillReferenced = await tx.roomImage.findFirst({
                  where: { roomId, imageKey: keyToDelete },
                  select: { id: true },
                });
                if (stillReferenced) keyToDelete = null;
              }
            }
          }

          const nextRoom = await tx.room.update({
            where: { id: roomId },
            data: {
              imageKey: saved.imageKey,
              imageMime: saved.imageMime,
              imageUpdatedAt: saved.imageUpdatedAt,
            },
            include: roomDetailInclude,
          });
          return { updated: nextRoom, previousImageKey: keyToDelete };
        },
      );

      // The DB commit succeeded; do not delete the newly committed image if old cleanup fails.
      savedKey = null;

      if (previousImageKey && previousImageKey !== saved.imageKey) {
        try {
          await this.images.remove(previousImageKey);
        } catch {
          this.logger.warn(
            `Failed to remove replaced preview image for room ${roomId}.`,
          );
        }
      }
      return toRoomDto(updated);
    } catch (error) {
      if (savedKey) await this.images.remove(savedKey);
      throw error;
    } finally {
      if (file?.path) {
        await unlink(file.path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') {
            this.logger.warn(
              JSON.stringify({ event: 'preview_staging_unlink_failed', code: error.code }),
            );
          }
        });
      }
    }
  }

  async removePreview(user: AuthUser, roomId: string) {
    this.assertAdmin(user);
    const { updated, previousImageKey } = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string; imageKey: string | null }>>`
        SELECT "id", "imageKey" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE
      `;
      const locked = lockedRows[0];
      if (!locked) {
        throw new ApiException(404, 'ROOM_NOT_FOUND', 'The requested room does not exist.');
      }

      if (tx.roomImage) {
        const currentCover = await tx.roomImage.findFirst({
          where: { roomId, isCover: true },
          select: { id: true, imageKey: true },
        });
        if (currentCover) {
          await tx.roomImage.delete({ where: { id: currentCover.id } });
          const remaining = await tx.roomImage.findMany({
            where: { roomId },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          });
          await this.batchUpdateSortOrder(
            tx,
            roomId,
            remaining.map((item) => item.id),
          );
          if (remaining.length > 0) {
            const nextCover = await tx.roomImage.update({
              where: { id: remaining[0].id },
              data: { isCover: true },
            });
            const nextRoom = await tx.room.update({
              where: { id: roomId },
              data: {
                imageKey: nextCover.imageKey,
                imageMime: nextCover.imageMime,
                imageUpdatedAt: nextCover.updatedAt,
              },
              include: roomDetailInclude,
            });
            return { updated: nextRoom, previousImageKey: currentCover.imageKey };
          }
          const clearedRoom = await tx.room.update({
            where: { id: roomId },
            data: { imageKey: null, imageMime: null, imageUpdatedAt: null },
            include: roomDetailInclude,
          });
          return { updated: clearedRoom, previousImageKey: currentCover.imageKey };
        }
      }

      const room = await tx.room.update({
        where: { id: roomId },
        data: { imageKey: null, imageMime: null, imageUpdatedAt: null },
        include: roomDetailInclude,
      });
      return { updated: room, previousImageKey: locked.imageKey };
    });
    if (previousImageKey && this.images) {
      try {
        await this.images.remove(previousImageKey);
      } catch {
        this.logger.warn(`Failed to remove deleted preview image for room ${roomId}.`);
      }
    }
    return toRoomDto(updated);
  }

  async previewMetadata(roomId: string) {
    if (!this.images) {
      throw new ApiException(404, 'PREVIEW_NOT_FOUND', 'Room preview not found.');
    }
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: { imageKey: true, imageMime: true, imageUpdatedAt: true },
    });
    if (!room?.imageKey || !room.imageMime) {
      throw new ApiException(404, 'PREVIEW_NOT_FOUND', 'Room preview not found.');
    }
    return {
      imageKey: room.imageKey,
      mime: room.imageMime,
      etag: `"${room.imageKey}"`,
      version: room.imageUpdatedAt ? String(room.imageUpdatedAt.getTime()) : null,
    };
  }

  async addImage(
    user: AuthUser,
    roomId: string,
    file?: Express.Multer.File,
    input?: UploadRoomImageDto,
  ) {
    this.assertAdmin(user);
    if (!this.images) {
      throw new ApiException(
        500,
        'IMAGE_STORAGE_UNAVAILABLE',
        'Room image storage is unavailable.',
      );
    }
    let savedKey: string | null = null;
    try {
      // Pre-flight check to avoid unnecessary disk writes when room is missing or quota is full.
      if (this.prisma.room?.findUnique && this.prisma.roomImage?.count) {
        const [roomExists, currentCount] = await Promise.all([
          this.prisma.room.findUnique({
            where: { id: roomId },
            select: { id: true },
          }),
          this.prisma.roomImage.count({ where: { roomId } }),
        ]);
        if (!roomExists) {
          throw new ApiException(
            404,
            'ROOM_NOT_FOUND',
            'The requested room does not exist.',
          );
        }
        if (currentCount >= MAX_IMAGES_PER_ROOM) {
          throw new ApiException(
            400,
            'ROOM_IMAGE_LIMIT',
            `A room can have at most ${MAX_IMAGES_PER_ROOM} photos.`,
          );
        }
      }

      const saved = await this.images.save(file!);
      savedKey = saved.imageKey;

      const updatedRoom = await this.prisma.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE
        `;
        if (!lockedRows.length) {
          throw new ApiException(
            404,
            'ROOM_NOT_FOUND',
            'The requested room does not exist.',
          );
        }

        const existingImages = await tx.roomImage.findMany({
          where: { roomId },
          select: { id: true, sortOrder: true, isCover: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
        if (existingImages.length >= MAX_IMAGES_PER_ROOM) {
          throw new ApiException(
            400,
            'ROOM_IMAGE_LIMIT',
            `A room can have at most ${MAX_IMAGES_PER_ROOM} photos.`,
          );
        }

        const makeCover =
          existingImages.length === 0 ||
          Boolean(input?.isCover) ||
          !existingImages.some((item) => item.isCover);
        const nextSortOrder =
          existingImages.length > 0
            ? existingImages[existingImages.length - 1].sortOrder + 1
            : 0;

        if (makeCover && existingImages.length > 0) {
          await tx.roomImage.updateMany({
            where: { roomId, isCover: true },
            data: { isCover: false },
          });
        }

        await tx.roomImage.create({
          data: {
            roomId,
            imageKey: saved.imageKey,
            imageMime: saved.imageMime,
            caption: input?.caption?.trim() || null,
            sortOrder: nextSortOrder,
            isCover: makeCover,
          },
        });

        if (makeCover) {
          return tx.room.update({
            where: { id: roomId },
            data: {
              imageKey: saved.imageKey,
              imageMime: saved.imageMime,
              imageUpdatedAt: saved.imageUpdatedAt,
            },
            include: roomDetailInclude,
          });
        }

        return tx.room.findUniqueOrThrow({
          where: { id: roomId },
          include: roomDetailInclude,
        });
      });

      savedKey = null;
      return toRoomDto(updatedRoom);
    } catch (error) {
      if (savedKey) await this.images.remove(savedKey).catch(() => undefined);
      throw error;
    } finally {
      if (file?.path) {
        await unlink(file.path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') {
            this.logger.warn(
              JSON.stringify({
                event: 'gallery_staging_unlink_failed',
                code: error.code,
              }),
            );
          }
        });
      }
    }
  }

  async updateImage(
    user: AuthUser,
    roomId: string,
    imageId: string,
    input: UpdateRoomImageDto,
  ) {
    this.assertAdmin(user);
    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE
      `;
      if (!lockedRows.length) {
        throw new ApiException(
          404,
          'ROOM_NOT_FOUND',
          'The requested room does not exist.',
        );
      }

      const target = await tx.roomImage.findFirst({
        where: { id: imageId, roomId },
      });
      if (!target) {
        throw new ApiException(
          404,
          'ROOM_IMAGE_NOT_FOUND',
          'Room photo not found.',
        );
      }

      if (input.isCover === true) {
        await tx.roomImage.updateMany({
          where: { roomId, id: { not: imageId }, isCover: true },
          data: { isCover: false },
        });
      }

      const updatedImage = await tx.roomImage.update({
        where: { id: imageId },
        data: {
          ...(input.caption !== undefined
            ? { caption: input.caption?.trim() || null }
            : {}),
          ...(input.isCover === true ? { isCover: true } : {}),
        },
      });

      if (input.isCover === true) {
        return tx.room.update({
          where: { id: roomId },
          data: {
            imageKey: updatedImage.imageKey,
            imageMime: updatedImage.imageMime,
            imageUpdatedAt: updatedImage.updatedAt,
          },
          include: roomDetailInclude,
        });
      }

      return tx.room.findUniqueOrThrow({
        where: { id: roomId },
        include: roomDetailInclude,
      });
    });

    return toRoomDto(updatedRoom);
  }

  async reorderImages(
    user: AuthUser,
    roomId: string,
    input: ReorderRoomImagesDto,
  ) {
    this.assertAdmin(user);
    const uniqueIds = [...new Set(input.imageIds)];
    if (uniqueIds.length !== input.imageIds.length) {
      throw new ApiException(
        400,
        'INVALID_IMAGE_ORDER',
        'Duplicate image IDs are not allowed.',
      );
    }

    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE
      `;
      if (!lockedRows.length) {
        throw new ApiException(
          404,
          'ROOM_NOT_FOUND',
          'The requested room does not exist.',
        );
      }

      const existing = await tx.roomImage.findMany({
        where: { roomId },
        select: { id: true },
      });
      const existingSet = new Set(existing.map((item) => item.id));
      if (
        existing.length !== uniqueIds.length ||
        uniqueIds.some((id) => !existingSet.has(id))
      ) {
        throw new ApiException(
          400,
          'INVALID_IMAGE_ORDER',
          'Image order must contain every photo belonging to this room.',
        );
      }

      await this.batchUpdateSortOrder(tx, roomId, uniqueIds);

      return tx.room.findUniqueOrThrow({
        where: { id: roomId },
        include: roomDetailInclude,
      });
    });

    return toRoomDto(updatedRoom);
  }

  async deleteImage(user: AuthUser, roomId: string, imageId: string) {
    this.assertAdmin(user);
    const { updatedRoom, deletedKey } = await this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE
        `;
        if (!lockedRows.length) {
          throw new ApiException(
            404,
            'ROOM_NOT_FOUND',
            'The requested room does not exist.',
          );
        }

        const target = await tx.roomImage.findFirst({
          where: { id: imageId, roomId },
        });
        if (!target) {
          throw new ApiException(
            404,
            'ROOM_IMAGE_NOT_FOUND',
            'Room photo not found.',
          );
        }

        await tx.roomImage.delete({ where: { id: imageId } });

        const remaining = await tx.roomImage.findMany({
          where: { roomId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });

        if (remaining.some((item, idx) => item.sortOrder !== idx)) {
          await this.batchUpdateSortOrder(
            tx,
            roomId,
            remaining.map((item) => item.id),
          );
        }

        let nextRoom;
        if (remaining.length === 0) {
          nextRoom = await tx.room.update({
            where: { id: roomId },
            data: { imageKey: null, imageMime: null, imageUpdatedAt: null },
            include: roomDetailInclude,
          });
        } else if (target.isCover || !remaining.some((item) => item.isCover)) {
          const nextCover = await tx.roomImage.update({
            where: { id: remaining[0].id },
            data: { isCover: true },
          });
          nextRoom = await tx.room.update({
            where: { id: roomId },
            data: {
              imageKey: nextCover.imageKey,
              imageMime: nextCover.imageMime,
              imageUpdatedAt: nextCover.updatedAt,
            },
            include: roomDetailInclude,
          });
        } else {
          nextRoom = await tx.room.findUniqueOrThrow({
            where: { id: roomId },
            include: roomDetailInclude,
          });
        }

        return { updatedRoom: nextRoom, deletedKey: target.imageKey };
      },
    );

    if (deletedKey && this.images) {
      try {
        await this.images.remove(deletedKey);
      } catch {
        this.logger.warn(
          `Failed to remove deleted gallery image for room ${roomId}.`,
        );
      }
    }

    return toRoomDto(updatedRoom);
  }

  async imageMetadata(roomId: string, imageId: string) {
    if (!this.images) {
      throw new ApiException(404, 'PREVIEW_NOT_FOUND', 'Room photo not found.');
    }
    const image = await this.prisma.roomImage.findFirst({
      where: { id: imageId, roomId },
      select: { imageKey: true, imageMime: true, updatedAt: true },
    });
    if (!image) {
      throw new ApiException(404, 'PREVIEW_NOT_FOUND', 'Room photo not found.');
    }
    return {
      imageKey: image.imageKey,
      mime: image.imageMime,
      etag: `"${image.imageKey}"`,
      version: String(image.updatedAt.getTime()),
    };
  }

  async openPreviewContent(meta: {
    imageKey: string;
    mime: string;
    etag: string;
    version: string | null;
  }) {
    if (!this.images) {
      throw new ApiException(404, 'PREVIEW_NOT_FOUND', 'Room preview not found.');
    }
    try {
      if (typeof this.images.openStream === 'function') {
        const { stream, size } = await this.images.openStream(meta.imageKey);
        return {
          mime: meta.mime,
          etag: meta.etag,
          version: meta.version,
          stream,
          size,
        };
      }
      const bytes = await this.images.read(meta.imageKey);
      return {
        mime: meta.mime,
        etag: meta.etag,
        version: meta.version,
        bytes,
        size: bytes.length,
      };
    } catch {
      throw new ApiException(404, 'PREVIEW_NOT_FOUND', 'Room preview not found.');
    }
  }

  async preview(roomId: string) {
    const meta = await this.previewMetadata(roomId);
    return this.openPreviewContent(meta);
  }

  async schedule(roomId: string, date?: string) {
    const day = campusDay(date);
    const now = new Date();
    const overlap = { roomId, startsAt: { lt: day.endsAt }, endsAt: { gt: day.startsAt } };
    const [room, classes, reservations, blocks, offers] = await Promise.all([
      this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true } }),
      this.prisma.classSchedule.findMany({
        where: overlap,
        select: { id: true, startsAt: true, endsAt: true },
      }),
      this.prisma.reservation.findMany({
        where: {
          ...overlap,
          OR: [
            { status: ReservationStatus.CONFIRMED },
            {
              status: ReservationStatus.PENDING,
              endsAt: { gt: now },
              pendingExpiresAt: { gt: now },
            },
          ],
        },
        select: { id: true, startsAt: true, endsAt: true, status: true, checkedOutAt: true },
      }),
      this.prisma.roomBlock?.findMany({
        where: { roomId, ...blockOverlap(day.startsAt, day.endsAt) },
        select: { id: true, startsAt: true, endsAt: true },
      }),
      this.prisma.waitlistEntry?.findMany({
        where: { roomId, ...offerOverlap(day.startsAt, day.endsAt) },
        select: { id: true, startsAt: true, endsAt: true },
      }),
    ]);
    if (!room) throw new ApiException(404, 'ROOM_NOT_FOUND', 'The requested room does not exist.');
    const entry = (
      item: { id: string; startsAt: Date; endsAt: Date },
      kind: 'class' | 'reservation' | 'pending' | 'block' | 'offer',
    ) => ({
      id: item.id,
      kind,
      startsAt: item.startsAt.toISOString(),
      endsAt: item.endsAt.toISOString(),
    });
    return {
      date: day.date,
      timeZone: campusTimeZone(),
      items: [
        ...classes.map((item) => entry(item, 'class')),
        ...(blocks ?? []).map((item) => entry(item, 'block')),
        ...(offers ?? []).map((item) => entry(item, 'offer')),
        ...reservations.map(occupiedEnd).filter((item) => item.endsAt > day.startsAt && item.endsAt > item.startsAt).map((item) =>
          entry(
            item,
            item.status === ReservationStatus.PENDING ? 'pending' : 'reservation',
          ),
        ),
      ].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id)),
    };
  }

  async checkInRoom(roomId: string) {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, code: true, status: true },
    });
    if (!room || room.status !== 'ACTIVE') {
      throw new ApiException(404, 'ROOM_UNAVAILABLE', 'This room is not available for check-in.');
    }
    return room;
  }

  async scheduleWeek(roomId: string, start?: string) {
    const first = campusDay(start);
    const now = new Date();
    const dates = Array.from({ length: 7 }, (_, offset) =>
      new Date(Date.parse(`${first.date}T00:00:00Z`) + offset * 86_400_000)
        .toISOString()
        .slice(0, 10),
    );
    const days = dates.map((date) => campusDay(date));
    const end = days[days.length - 1].endsAt;
    const overlap = { roomId, startsAt: { lt: end }, endsAt: { gt: first.startsAt } };
    const [room, classes, reservations, blocks, offers] = await Promise.all([
      this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true } }),
      this.prisma.classSchedule.findMany({
        where: overlap,
        select: { id: true, startsAt: true, endsAt: true },
      }),
      this.prisma.reservation.findMany({
        where: {
          ...overlap,
          OR: [
            { status: ReservationStatus.CONFIRMED },
            {
              status: ReservationStatus.PENDING,
              endsAt: { gt: now },
              pendingExpiresAt: { gt: now },
            },
          ],
        },
        select: { id: true, startsAt: true, endsAt: true, status: true, checkedOutAt: true },
      }),
      this.prisma.roomBlock?.findMany({
        where: { roomId, ...blockOverlap(first.startsAt, end) },
        select: { id: true, startsAt: true, endsAt: true },
      }),
      this.prisma.waitlistEntry?.findMany({
        where: { roomId, ...offerOverlap(first.startsAt, end) },
        select: { id: true, startsAt: true, endsAt: true },
      }),
    ]);
    if (!room) throw new ApiException(404, 'ROOM_NOT_FOUND', 'The requested room does not exist.');
    return days.map((day) => {
      const inDay = (item: { startsAt: Date; endsAt: Date }) =>
        item.startsAt < day.endsAt && item.endsAt > day.startsAt && item.endsAt > item.startsAt;
      const entry = (
        item: { id: string; startsAt: Date; endsAt: Date },
        kind: 'class' | 'reservation' | 'pending' | 'block' | 'offer',
      ) => ({
        id: item.id,
        kind,
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
      });
      return {
        date: day.date,
        timeZone: campusTimeZone(),
        items: [
          ...classes.filter(inDay).map((item) => entry(item, 'class')),
          ...(blocks ?? []).filter(inDay).map((item) => entry(item, 'block')),
          ...(offers ?? []).filter(inDay).map((item) => entry(item, 'offer')),
          ...reservations
            .map(occupiedEnd)
            .filter(inDay)
            .map((item) =>
              entry(
                item,
                item.status === ReservationStatus.PENDING
                  ? 'pending'
                  : 'reservation',
              ),
            ),
        ].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id)),
      };
    });
  }
}
