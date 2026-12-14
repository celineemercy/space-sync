-- Add NO_SHOW status and QR check-in timestamps to Reservation
ALTER TYPE "ReservationStatus" ADD VALUE IF NOT EXISTS 'NO_SHOW';

ALTER TABLE "Reservation"
  ADD COLUMN IF NOT EXISTS "checkedInAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "noShowAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Reservation_noshow_sweep_idx"
  ON "Reservation" ("startsAt")
  WHERE "status" = 'CONFIRMED' AND "checkedInAt" IS NULL;
