-- CreateTable
CREATE TABLE "RoomImage" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "imageKey" TEXT NOT NULL,
    "imageMime" TEXT NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isCover" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoomImage_imageKey_key" ON "RoomImage"("imageKey");

-- CreateIndex
CREATE INDEX "RoomImage_roomId_sortOrder_idx" ON "RoomImage"("roomId", "sortOrder");

-- AddForeignKey
ALTER TABLE "RoomImage" ADD CONSTRAINT "RoomImage_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing single cover images from Room into RoomImage without data loss
INSERT INTO "RoomImage" ("id", "roomId", "imageKey", "imageMime", "sortOrder", "isCover", "createdAt", "updatedAt")
SELECT
    'legacy-' || "id",
    "id",
    "imageKey",
    COALESCE("imageMime", 'image/jpeg'),
    0,
    true,
    COALESCE("imageUpdatedAt", CURRENT_TIMESTAMP),
    COALESCE("imageUpdatedAt", CURRENT_TIMESTAMP)
FROM "Room"
WHERE "imageKey" IS NOT NULL;
