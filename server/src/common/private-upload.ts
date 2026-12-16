import { applyDecorators, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { mkdir, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  stagingDirectory,
  MAX_STAGED_FILES,
} from '../reservations/documents.service.js';
import { BookingUploadLimitGuard } from '../reservations/booking-upload.guard.js';
import { StagingCleanupInterceptor } from '../reservations/staging-cleanup.interceptor.js';
import { ApiException } from './api-exception.js';

export function PrivateUpload(field: string, maxSize = 10 * 1024 * 1024) {
  return applyDecorators(
    UseGuards(BookingUploadLimitGuard),
    UseInterceptors(
      StagingCleanupInterceptor,
      FileInterceptor(field, {
        storage: diskStorage({
          destination: (_req, _file, cb) => {
            const directory = stagingDirectory();
            void mkdir(directory, { recursive: true, mode: 0o700 })
              .then(() => readdir(directory))
              .then((entries) => {
                cb(
                  entries.length >= MAX_STAGED_FILES
                    ? new ApiException(
                        503,
                        'UPLOAD_STORAGE_BUSY',
                        'Coba unggah kembali nanti.',
                      )
                    : null,
                  directory,
                );
              })
              .catch((error: Error) => cb(error, directory));
          },
          filename: (_req, _file, cb) => cb(null, randomUUID()),
        }),
        limits: { fileSize: maxSize, files: 1, fields: 10, fieldSize: 8192 },
      }),
    ),
  );
}
