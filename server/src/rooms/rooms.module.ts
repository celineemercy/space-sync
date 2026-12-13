import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RoomImagesService } from './room-images.service.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';

@Module({
  imports: [AuthModule],
  controllers: [RoomsController],
  providers: [RoomsService, RoomImagesService],
  exports: [RoomImagesService],
})
export class RoomsModule {}
