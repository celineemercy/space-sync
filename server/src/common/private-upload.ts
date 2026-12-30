import { applyDecorators, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { mkdir, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  stagingDirectory,
  MAX_STAGED_FILES,
} from '../reservations/documents.service.js';
import {
  BookingUploadLimitGuard,
  UploadScope,
} from '../reservations/booking-upload.guard.js';
import { StagingCleanupInterceptor } from '../reservations/staging-cleanup.interceptor.js';
import { ApiException } from './api-exception.js';

export const DEFAULT_DOCUMENT_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/octet-stream',
]);

export const IMAGE_ONLY_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/octet-stream',
]);

export function PrivateUpload(
  field: string,
  maxSize = 10 * 1024 * 1024,
  allowedMimes: ReadonlySet<string> = DEFAULT_DOCUMENT_UPLOAD_MIMES,
  scope = 'booking',
) {
  return applyDecorators(
    UploadScope(scope),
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
        fileFilter: (_req, file, cb) => {
          const declared = file.mimetype?.split(';')[0].trim().toLowerCase();
          if (declared && !allowedMimes.has(declared)) {
            cb(
              new ApiException(
                400,
                'INVALID_DOCUMENT',
                'Unsupported file type.',
              ),
              false,
            );
            return;
          }
          cb(null, true);
        },
        limits: { fileSize: maxSize, files: 1, fields: 10, fieldSize: 8192 },
      }),
    ),
  );
}
