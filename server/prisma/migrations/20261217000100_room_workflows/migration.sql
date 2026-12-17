ALTER TABLE "Reservation" ADD COLUMN "checkedOutAt" TIMESTAMP(3);

CREATE TABLE "RoomBlock" (
  "id" TEXT PRIMARY KEY,
  "roomId" TEXT NOT NULL REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "creatorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "cancelledAt" TIMESTAMP(3)
);
CREATE INDEX "RoomBlock_roomId_startsAt_endsAt_cancelledAt_idx" ON "RoomBlock"("roomId", "startsAt", "endsAt", "cancelledAt");

CREATE TABLE "WaitlistEntry" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "roomId" TEXT NOT NULL REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "offerExpiresAt" TIMESTAMP(3),
  "withdrawnAt" TIMESTAMP(3),
  "reservationId" TEXT REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WaitlistEntry_reservationId_key" ON "WaitlistEntry"("reservationId");
CREATE INDEX "WaitlistEntry_roomId_startsAt_endsAt_offerExpiresAt_idx" ON "WaitlistEntry"("roomId", "startsAt", "endsAt", "offerExpiresAt");
CREATE INDEX "WaitlistEntry_userId_createdAt_idx" ON "WaitlistEntry"("userId", "createdAt");

CREATE TABLE "InboxNotification" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "InboxNotification_eventKey_key" ON "InboxNotification"("eventKey");
CREATE INDEX "InboxNotification_userId_createdAt_id_idx" ON "InboxNotification"("userId", "createdAt", "id");
CREATE INDEX "InboxNotification_userId_readAt_idx" ON "InboxNotification"("userId", "readAt");
