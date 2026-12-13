import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ListRoomsDto, ListRoomsPagedDto } from './dto/list-rooms.dto.js';
import { RoomsService } from './rooms.service.js';

@Controller('rooms')
@UseGuards(JwtAuthGuard)
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Get()
  list(@Query() filters: ListRoomsDto) {
    return this.rooms.list(filters);
  }

  @Get('paged')
  listPaged(@Query() filters: ListRoomsPagedDto) {
    return this.rooms.listPaged(filters);
  }

  @Get(':roomId')
  detail(@Param('roomId') roomId: string) {
    return this.rooms.detail(roomId);
  }

  @Get(':roomId/schedule')
  schedule(@Param('roomId') roomId: string, @Query('date') date?: string) {
    return this.rooms.schedule(roomId, date);
  }

  @Get(':roomId/schedule/week')
  scheduleWeek(@Param('roomId') roomId: string, @Query('start') start?: string) {
    return this.rooms.scheduleWeek(roomId, start);
  }
}
