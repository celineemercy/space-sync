import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.js';
import { PrivateUpload } from '../common/private-upload.js';
import { ChangesService } from './changes.service.js';
import { ChangeReservationDto, ListChangesDto } from './dto/change-reservation.dto.js';
import { RejectReservationDto } from './dto/reject-reservation.dto.js';

@Controller('reservation-changes')
@UseGuards(JwtAuthGuard)
export class ChangesController {
  constructor(private readonly changes: ChangesService) {}
  @Get() list(
    @CurrentUser() user: AuthUser,
    @Query('reservationId') id?: string,
  ) {
    return this.changes.list(user, id);
  }
  @Get('page') page(@CurrentUser() user: AuthUser, @Query() query: ListChangesDto) { return this.changes.page(user, query); }
  @Post('reservation/:id')
  @PrivateUpload('document')
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() input: ChangeReservationDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.changes.submit(user, id, input, file);
  }
  @Post(':id/approve') approve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.changes.decide(user, id, 'APPROVED');
  }
  @Post(':id/reject') reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: RejectReservationDto,
  ) {
    return this.changes.decide(user, id, 'REJECTED', body.reason);
  }
  @Post(':id/withdraw') withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.changes.decide(user, id, 'WITHDRAWN');
  }
  @Get(':id/document') async document(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    const file = await this.changes.document(user, id);
    response.set({
      'Content-Type': file.mime,
      'Content-Length': String(file.size),
      'Content-Disposition': `attachment; filename="${file.name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    response.on('close', () => file.stream.destroy());
    file.stream.on('error', () => response.destroy());
    file.stream.pipe(response);
  }
}
