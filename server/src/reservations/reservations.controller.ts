import {
  Body,
  Controller,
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
import { mkdir, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { AdminGuard } from '../auth/admin.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ApiException } from '../common/api-exception.js';
import { validateBookingWindow } from '../common/booking-policy.js';
import { parseTimeRange } from '../common/time-range.js';
import { BookingUploadLimitGuard } from './booking-upload.guard.js';
import { CheckInDto } from './dto/check-in.dto.js';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import { ListReservationsPagedDto } from './dto/list-reservations-paged.dto.js';
import { RejectReservationDto } from './dto/reject-reservation.dto.js';
import {
  MAX_DOCUMENT_SIZE,
  MAX_STAGED_FILES,
  sanitizeDocumentName,
  stagingDirectory,
} from './documents.service.js';
import { ReservationsService } from './reservations.service.js';
import { StagingCleanupInterceptor } from './staging-cleanup.interceptor.js';

const ALLOWED_DECLARED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/octet-stream',
]);

@Controller('reservations')
@UseGuards(JwtAuthGuard)
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Post()
  @UseGuards(BookingUploadLimitGuard)
  @UseInterceptors(
    StagingCleanupInterceptor,
    FileInterceptor('document', {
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
      fileFilter: (request: Request, file, callback) => {
        const body = request.body as Record<string, unknown> | undefined;
        if (
          typeof body?.startsAt === 'string' &&
          typeof body?.endsAt === 'string'
        ) {
          try {
            const { startsAt, endsAt } = parseTimeRange(body.startsAt, body.endsAt);
            validateBookingWindow(startsAt, endsAt, Date.now(), 'booking');
          } catch (error) {
            callback(error as Error, false);
            return;
          }
        }
        const declared = file.mimetype?.split(';')[0].trim().toLowerCase();
        if (declared && !ALLOWED_DECLARED_UPLOAD_MIMES.has(declared)) {
          callback(
            new ApiException(
              400,
              'INVALID_DOCUMENT',
              'Use a PDF, JPG, or PNG file.',
            ),
            false,
          );
          return;
        }
        callback(null, true);
      },
      limits: {
        fileSize: MAX_DOCUMENT_SIZE,
        files: 1,
        fields: 10,
        fieldSize: 8 * 1024,
      },
    }),
  )
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateReservationDto,
    @UploadedFile() document?: Express.Multer.File,
  ) {
    return this.reservations.create(user, input, document);
  }

  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.reservations.mine(user);
  }

  @Get('mine/paged')
  minePaged(
    @CurrentUser() user: AuthUser,
    @Query() query: ListReservationsPagedDto,
  ) {
    return this.reservations.minePaged(user, query);
  }

  @Get('admin')
  @UseGuards(AdminGuard)
  adminList(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('date') date?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('roomId') roomId?: string,
  ) {
    return this.reservations.adminList(
      user,
      status,
      page,
      date,
      limit,
      search,
      roomId,
    );
  }

  @Get('admin/export')
  @UseGuards(AdminGuard)
  async adminExport(
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
    @Query('status') status?: string,
    @Query('date') date?: string,
    @Query('search') search?: string,
    @Query('roomId') roomId?: string,
  ) {
    const csv = await this.reservations.adminExportCsv(
      user,
      status,
      date,
      search,
      roomId,
    );
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="reservations-export.csv"',
    );
    response.setHeader('Cache-Control', 'private, no-store');
    response.send(csv);
  }

  @Post('admin/rooms/:roomId/cancel-affected')
  @UseGuards(AdminGuard)
  cancelAffected(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Body() body?: { reason?: string },
  ) {
    return this.reservations.cancelAffectedForRoom(user, roomId, body?.reason);
  }

  @Get('admin/:reservationId')
  @UseGuards(AdminGuard)
  adminDetail(@CurrentUser() user: AuthUser, @Param('reservationId') id: string) {
    return this.reservations.adminDetail(user, id);
  }

  @Patch('admin/:reservationId/approve')
  @UseGuards(AdminGuard)
  approve(@CurrentUser() user: AuthUser, @Param('reservationId') id: string) {
    return this.reservations.decide(user, id, 'CONFIRMED');
  }

  @Patch('admin/:reservationId/reject')
  @UseGuards(AdminGuard)
  reject(
    @CurrentUser() user: AuthUser,
    @Param('reservationId') id: string,
    @Body() body: RejectReservationDto,
  ) {
    return this.reservations.decide(user, id, 'REJECTED', body.reason);
  }

  @Get(':reservationId')
  detail(@CurrentUser() user: AuthUser, @Param('reservationId') id: string) {
    return this.reservations.detail(user, id);
  }

  @Get(':reservationId/document')
  async document(
    @CurrentUser() user: AuthUser,
    @Param('reservationId') id: string,
    @Res() response: Response,
  ) {
    const result = await this.reservations.document(user, id);
    const filename = sanitizeDocumentName(result.name, result.mime);
    response.setHeader('Content-Type', result.mime);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    if (result.size !== undefined) {
      response.setHeader('Content-Length', String(result.size));
    }
    if ('stream' in result && result.stream) {
      const stream = result.stream;
      response.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.on('error', () => {
        if (!response.headersSent) {
          response.removeHeader('Content-Length');
          response.removeHeader('Content-Type');
          response.removeHeader('Content-Disposition');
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

  @Post('check-in-by-room')
  checkInByRoom(@CurrentUser() user: AuthUser, @Body() body: CheckInDto) {
    return this.reservations.checkInByRoom(user, body.roomCode, body.checkInToken);
  }

  @Post(':reservationId/check-in')
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param('reservationId') reservationId: string,
    @Body() body: CheckInDto,
  ) {
    return this.reservations.checkIn(user, reservationId, body.roomCode, body.checkInToken);
  }

  @Post(':reservationId/check-out')
  checkout(@CurrentUser() user: AuthUser, @Param('reservationId') id: string) {
    return this.reservations.checkout(user, id);
  }

  @Patch(':reservationId/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('reservationId') reservationId: string,
  ) {
    return this.reservations.cancel(user, reservationId);
  }
}
