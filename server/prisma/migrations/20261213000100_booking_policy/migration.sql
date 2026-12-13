ALTER TABLE "Reservation" ADD COLUMN "pendingExpiresAt" TIMESTAMP(3);
ALTER TABLE "Reservation" ADD COLUMN "policyReviewRequired" BOOLEAN NOT NULL DEFAULT false;

WITH ranked_pending AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "createdAt" ASC, "id" ASC) AS pending_rank
  FROM "Reservation"
  WHERE "status" = 'PENDING'
)
UPDATE "Reservation" AS r
SET "pendingExpiresAt" = NOW() + INTERVAL '24 hours',
    "policyReviewRequired" = (
      r."endsAt" - r."startsAt" > INTERVAL '8 hours'
      OR r."startsAt" > NOW() + INTERVAL '30 days'
      OR rp.pending_rank > 3
    )
FROM ranked_pending AS rp
WHERE r."id" = rp."id";

CREATE INDEX "Reservation_status_pendingExpiresAt_idx" ON "Reservation"("status", "pendingExpiresAt");
CREATE INDEX "Reservation_userId_status_pendingExpiresAt_idx" ON "Reservation"("userId", "status", "pendingExpiresAt");
