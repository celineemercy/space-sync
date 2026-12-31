-- Enforce at the database layer that no two active confirmed reservations
-- for the same room can ever overlap in time (even if application locking is bypassed).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "reservation_no_confirmed_overlap"
  EXCLUDE USING gist (
    "roomId" WITH =,
    tsrange("startsAt", "endsAt", '[)') WITH &&
  )
  WHERE ("status" = 'CONFIRMED' AND "checkedOutAt" IS NULL);
