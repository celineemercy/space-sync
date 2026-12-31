ALTER TABLE "Room"
  ADD COLUMN "requiresApproval" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "autoApproveMaxMinutes" INTEGER;
