-- Add structured booking context fields to Reservation
ALTER TABLE "Reservation"
  ADD COLUMN IF NOT EXISTS "purpose" TEXT,
  ADD COLUMN IF NOT EXISTS "organization" TEXT,
  ADD COLUMN IF NOT EXISTS "expectedAttendees" INTEGER;
