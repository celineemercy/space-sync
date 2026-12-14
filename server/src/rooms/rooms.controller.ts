import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import type { Response } from 'express';
import { AdminGuard } from '../auth/admin.guard.js';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ApiException } from '../common/api-exception.js';
import {
  MAX_STAGED_FILES,
  stagingDirectory,
} from '../reservations/documents.service.js';
import { CreateRoomDto } from './dto/create-room.dto.js';
import { ListRoomsDto, ListRoomsPagedDto } from './dto/list-rooms.dto.js';
import { UpdateRoomDto } from './dto/update-room.dto.js';
import { MAX_ROOM_IMAGE_SIZE } from './room-images.service.js';
import { RoomsService } from './rooms.service.js';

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
  @UseInterceptors(
    FileInterceptor('image', {
      storage: diskStorage({
        destination: (_request, _file, callback) => {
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
        filename: (_request, _file, callback) => callback(null, randomUUID()),
      }),
      limits: { fileSize: MAX_ROOM_IMAGE_SIZE, files: 1 },
    }),
  )
  uploadPreview(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.rooms.uploadPreview(user, roomId, image);
  }

  @Delete(':roomId/preview')
  @UseGuards(JwtAuthGuard, AdminGuard)
  removePreview(@CurrentUser() user: AuthUser, @Param('roomId') roomId: string) {
    return this.rooms.removePreview(user, roomId);
  }

  @Get(':roomId/preview')
  async preview(@Param('roomId') roomId: string, @Res() response: Response) {
    const result = await this.rooms.preview(roomId);
    response.setHeader('Content-Type', result.mime);
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'public, max-age=3600');
    response.send(result.bytes);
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
