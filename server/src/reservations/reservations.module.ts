import { RoomWorkflowsController } from './room-workflows.controller.js';
import { ChangesController } from './changes.controller.js';
import { ChangesService } from './changes.service.js';
import { IssuesController } from './issues.controller.js';
import { IssuesService } from './issues.service.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UploadLimiterService } from '../common/upload-limiter.service.js';
import { ReservationsController } from './reservations.controller.js';
import { ReservationsService } from './reservations.service.js';
import { DocumentsService } from './documents.service.js';
import { BookingUploadLimitGuard } from './booking-upload.guard.js';
import { StagingCleanupInterceptor } from './staging-cleanup.interceptor.js';
import { AdminController } from './admin.controller.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RoomsModule } from '../rooms/rooms.module.js';

@Module({
  imports: [AuthModule, NotificationsModule, RoomsModule],
  controllers: [ReservationsController, AdminController,
    ChangesController,
    IssuesController,
    RoomWorkflowsController,
  ],
  providers: [
    ReservationsService,
    ChangesService,
    IssuesService,
    DocumentsService,
    UploadLimiterService,
    BookingUploadLimitGuard,
    StagingCleanupInterceptor,
  ],
})
export class ReservationsModule {}
