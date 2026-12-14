-- Composite & partial indexes for hot reservation, room, and maintenance queries

CREATE INDEX IF NOT EXISTS "Room_status_code_idx"
  ON "Room" ("status", "code");

CREATE INDEX IF NOT EXISTS "Reservation_status_createdAt_idx"
  ON "Reservation" ("status", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "Reservation_createdAt_idx"
  ON "Reservation" ("createdAt" DESC);

-- Partial index for active reservation overlap checks
CREATE INDEX IF NOT EXISTS "Reservation_active_overlap_idx"
  ON "Reservation" ("roomId", "startsAt", "endsAt")
  WHERE "status" IN ('PENDING', 'CONFIRMED');

-- Partial indexes for 60s document retention cleanup
CREATE INDEX IF NOT EXISTS "Reservation_doc_decided_idx"
  ON "Reservation" ("status", "decidedAt")
  WHERE "documentKey" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "Reservation_doc_ends_idx"
  ON "Reservation" ("status", "endsAt")
  WHERE "documentKey" IS NOT NULL;

-- Partial index for pending expiry endsAt branch
CREATE INDEX IF NOT EXISTS "Reservation_pending_endsAt_idx"
  ON "Reservation" ("endsAt")
  WHERE "status" = 'PENDING';

-- Covering index for weekly confirmed room statistics
CREATE INDEX IF NOT EXISTS "Reservation_confirmed_week_idx"
  ON "Reservation" ("status", "startsAt")
  INCLUDE ("roomId")
  WHERE "status" = 'CONFIRMED';

-- Case-insensitive lookup index for facility names
CREATE INDEX IF NOT EXISTS "Facility_lower_name_idx"
  ON "Facility" (LOWER("name"));
