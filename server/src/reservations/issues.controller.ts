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
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/auth-user.js';
import { PrivateUpload } from '../common/private-upload.js';
import { IssuesService } from './issues.service.js';
import {
  CreateFacilityIssueDto,
  UpdateFacilityIssueDto,
  ListFacilityIssuesDto,
} from './dto/facility-issue.dto.js';
@Controller('facility-issues')
@UseGuards(JwtAuthGuard)
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}
  @Get() list(
    @CurrentUser() user: AuthUser,
    @Query() query: ListFacilityIssuesDto,
  ) {
    return this.issues.list(user, query);
  }
  @Get('page') page(
    @CurrentUser() user: AuthUser,
    @Query() query: ListFacilityIssuesDto,
    @Query('cursor') cursor?: string,
  ) {
    return this.issues.list(user, query, cursor);
  }
  @Post()
  @PrivateUpload('photo', 5 * 1024 * 1024)
  create(
    @CurrentUser() user: AuthUser,
    @Body() body: CreateFacilityIssueDto,
    @UploadedFile() photo?: Express.Multer.File,
  ) {
    return this.issues.create(user, body, photo);
  }
  @Get(':id') detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.issues.detail(user, id);
  }
  @Patch(':id') update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: UpdateFacilityIssueDto,
  ) {
    return this.issues.update(user, id, body);
  }
  @Get(':id/photo') async photo(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    const file = await this.issues.photo(user, id);
    response.set({
      'Content-Type': file.mime,
      'Content-Length': String(file.size),
      'Content-Disposition': `attachment; filename="${file.name ?? 'photo'}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    response.on('close', () => file.stream.destroy());
    file.stream.on('error', () => response.destroy());
    file.stream.pipe(response);
  }
}
