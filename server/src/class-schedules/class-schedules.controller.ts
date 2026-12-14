import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ClassSchedulesService } from './class-schedules.service.js';
import {
  CreateClassScheduleDto,
  ImportClassSchedulesDto,
  ListClassSchedulesDto,
  UpdateClassScheduleDto,
} from './dto/class-schedule.dto.js';

@Controller('class-schedules')
@UseGuards(JwtAuthGuard, AdminGuard)
export class ClassSchedulesController {
  constructor(private readonly schedules: ClassSchedulesService) {}

  @Get()
  list(@Query() query: ListClassSchedulesDto) {
    return this.schedules.list(query);
  }

  @Post()
  create(@Body() input: CreateClassScheduleDto) {
    return this.schedules.create(input);
  }

  @Post('import')
  importBulk(@Body() input: ImportClassSchedulesDto) {
    return this.schedules.importBulk(input);
  }

  @Patch(':scheduleId')
  update(
    @Param('scheduleId') scheduleId: string,
    @Body() input: UpdateClassScheduleDto,
  ) {
    return this.schedules.update(scheduleId, input);
  }

  @Delete(':scheduleId')
  remove(@Param('scheduleId') scheduleId: string) {
    return this.schedules.remove(scheduleId);
  }
}
