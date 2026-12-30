import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { diskStorage } from 'multer';
import { toDataURL } from 'qrcode';
import { issueCheckInToken } from '../common/check-in-token.js';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { AdminGuard } from '../auth/admin.guard.js';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ApiException } from '../common/api-exception.js';
import { campusTimeZone } from '../common/campus-date.js';
import {
  MAX_STAGED_FILES,
  stagingDirectory,
} from '../reservations/documents.service.js';
import { StagingCleanupInterceptor } from '../reservations/staging-cleanup.interceptor.js';
import { CreateRoomDto } from './dto/create-room.dto.js';
import { ListRoomsDto, ListRoomsPagedDto } from './dto/list-rooms.dto.js';
import {
  ReorderRoomImagesDto,
  UpdateRoomImageDto,
  UploadRoomImageDto,
} from './dto/room-image.dto.js';
import { UpdateRoomDto } from './dto/update-room.dto.js';
import { MAX_ROOM_IMAGE_SIZE } from './room-images.service.js';
import { RoomsService } from './rooms.service.js';

const ALLOWED_IMAGE_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/octet-stream',
]);

const roomImageUploadOptions = {
  storage: diskStorage({
    destination: (_request: Request, _file: Express.Multer.File, callback: (error: Error | null, destination: string) => void) => {
      const stage = stagingDirectory();
      void mkdir(stage, { recursive: true, mode: 0o700 })
        .then(() => readdir(stage))
        .then((entries) => {
          if (entries.length >= MAX_STAGED_FILES) {
            callback(
              new ApiException(
                503,
                'UPLOAD_STORAGE_BUSY',
                'Upload storage is temporarily busy. Please try again.',
              ),
              stage,
            );
            return;
          }
          callback(null, stage);
        })
        .catch((error: Error) => callback(error, stage));
    },
    filename: (_request: Request, _file: Express.Multer.File, callback: (error: Error | null, filename: string) => void) =>
      callback(null, randomUUID()),
  }),
  fileFilter: (_request: Request, file: Express.Multer.File, callback: (error: Error | null, acceptFile: boolean) => void) => {
    const declared = file.mimetype?.split(';')[0].trim().toLowerCase();
    if (declared && !ALLOWED_IMAGE_UPLOAD_MIMES.has(declared)) {
      callback(
        new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'Attach a JPG, PNG, or WebP photo up to 5 MB.',
        ),
        false,
      );
      return;
    }
    callback(null, true);
  },
  limits: {
    fileSize: MAX_ROOM_IMAGE_SIZE,
    files: 1,
    fields: 5,
    fieldSize: 4 * 1024,
  },
};

function matchesIfNoneMatch(
  header: string | string[] | undefined,
  etag: string,
): boolean {
  if (!header) return false;
  const raw = Array.isArray(header) ? header.join(',') : header;
  const normalize = (tag: string) => tag.trim().replace(/^W\//i, '');
  const target = normalize(etag);
  return raw.split(',').some((part) => {
    const trimmed = part.trim();
    return trimmed === '*' || normalize(trimmed) === target;
  });
}

@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  list(@Query() filters: ListRoomsDto) {
    return this.rooms.list(filters);
  }

  @Get('paged')
  @UseGuards(JwtAuthGuard)
  listPaged(@Query() filters: ListRoomsPagedDto) {
    return this.rooms.listPaged(filters);
  }

  @Get('facilities')
  @UseGuards(JwtAuthGuard)
  listFacilities() {
    return this.rooms.listFacilities();
  }

  @Get('booking-context')
  @UseGuards(JwtAuthGuard)
  bookingContext() {
    return { timeZone: campusTimeZone() };
  }

  @Post()
  @UseGuards(JwtAuthGuard, AdminGuard)
  create(@CurrentUser() user: AuthUser, @Body() input: CreateRoomDto) {
    return this.rooms.create(user, input);
  }

  @Get(':roomId')
  @UseGuards(JwtAuthGuard)
  detail(@Param('roomId') roomId: string) {
    return this.rooms.detail(roomId);
  }

  @Patch(':roomId')
  @UseGuards(JwtAuthGuard, AdminGuard)
  update(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Body() input: UpdateRoomDto,
  ) {
    return this.rooms.update(user, roomId, input);
  }

  @Post(':roomId/preview')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @UseInterceptors(
    StagingCleanupInterceptor,
    FileInterceptor('image', roomImageUploadOptions),
  )
  uploadPreview(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.rooms.uploadPreview(user, roomId, image);
  }

  @Post(':roomId/images')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @UseInterceptors(
    StagingCleanupInterceptor,
    FileInterceptor('image', roomImageUploadOptions),
  )
  addImage(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Body() body: UploadRoomImageDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.rooms.addImage(user, roomId, image, body);
  }

  @Put(':roomId/images/reorder')
  @UseGuards(JwtAuthGuard, AdminGuard)
  reorderImages(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Body() body: ReorderRoomImagesDto,
  ) {
    return this.rooms.reorderImages(user, roomId, body);
  }

  @Patch(':roomId/images/:imageId')
  @UseGuards(JwtAuthGuard, AdminGuard)
  updateImage(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Param('imageId') imageId: string,
    @Body() body: UpdateRoomImageDto,
  ) {
    return this.rooms.updateImage(user, roomId, imageId, body);
  }

  @Delete(':roomId/images/:imageId')
  @UseGuards(JwtAuthGuard, AdminGuard)
  deleteImage(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Param('imageId') imageId: string,
  ) {
    return this.rooms.deleteImage(user, roomId, imageId);
  }

  @Get(':roomId/images/:imageId')
  @Throttle({ default: { ttl: 60_000, limit: 180 } })
  async getImage(
    @Param('roomId') roomId: string,
    @Param('imageId') imageId: string,
    @Query('v') version: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const meta = await this.rooms.imageMetadata(roomId, imageId);
    return this.streamImageResponse(meta, version, request, response);
  }

  @Delete(':roomId/preview')
  @UseGuards(JwtAuthGuard, AdminGuard)
  removePreview(@CurrentUser() user: AuthUser, @Param('roomId') roomId: string) {
    return this.rooms.removePreview(user, roomId);
  }

  @Get(':roomId/preview')
  @Throttle({ default: { ttl: 60_000, limit: 180 } })
  async preview(
    @Param('roomId') roomId: string,
    @Query('v') version: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const meta = await this.rooms.previewMetadata(roomId);
    return this.streamImageResponse(meta, version, request, response);
  }

  private async streamImageResponse(
    meta: {
      imageKey: string;
      mime: string;
      etag: string;
      version: string | null;
    },
    version: string | undefined,
    request: Request,
    response: Response,
  ) {
    response.setHeader('ETag', meta.etag);
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const isImmutable = Boolean(version && meta.version && version === meta.version);
    response.setHeader(
      'Cache-Control',
      isImmutable
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=300, must-revalidate',
    );
    if (matchesIfNoneMatch(request.headers['if-none-match'], meta.etag)) {
      response.status(304).end();
      return;
    }
    const result = await this.rooms.openPreviewContent(meta);
    response.setHeader('Content-Type', result.mime);
    response.setHeader('Content-Length', String(result.size));
    if ('stream' in result && result.stream) {
      const stream = result.stream;
      response.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.on('error', () => {
        if (!response.headersSent) {
          response.removeHeader('Content-Length');
          response.removeHeader('Content-Type');
          response.removeHeader('ETag');
          response.setHeader('Cache-Control', 'no-store');
          response.status(404).end();
        } else {
          response.end();
        }
      });
      stream.pipe(response);
      return;
    }
    response.send(result.bytes);
  }

  @Get(':roomId/check-in-qr')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @Header('Cache-Control', 'private, no-store')
  async checkInQr(@Param('roomId') roomId: string) {
    const room = await this.rooms.checkInRoom(roomId);
    const { token, expiresAt } = issueCheckInToken(room.id);
    const payload = `space-sync:check-in:${encodeURIComponent(room.code)}:${token}`;
    return { image: await toDataURL(payload, { width: 400 }), expiresAt };
  }

  @Get(':roomId/schedule')
  @UseGuards(JwtAuthGuard)
  schedule(@Param('roomId') roomId: string, @Query('date') date?: string) {
    return this.rooms.schedule(roomId, date);
  }

  @Get(':roomId/schedule/week')
  @UseGuards(JwtAuthGuard)
  scheduleWeek(@Param('roomId') roomId: string, @Query('start') start?: string) {
    return this.rooms.scheduleWeek(roomId, start);
  }
}
