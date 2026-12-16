-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "FacilityIssueStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'RESOLVED', 'REJECTED');

-- CreateTable
CREATE TABLE "ReservationChangeRequest" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "facilityIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "originalRoomCode" TEXT NOT NULL,
    "originalRoomId" TEXT NOT NULL,
    "originalStartsAt" TIMESTAMP(3) NOT NULL,
    "originalEndsAt" TIMESTAMP(3) NOT NULL,
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "documentKey" TEXT NOT NULL,
    "documentName" TEXT NOT NULL,
    "documentMime" TEXT NOT NULL,
    "documentSize" INTEGER NOT NULL,
    "rejectionReason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReservationChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FacilityIssue" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "FacilityIssueStatus" NOT NULL DEFAULT 'NEW',
    "photoKey" TEXT,
    "photoName" TEXT,
    "photoMime" TEXT,
    "photoSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FacilityIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FacilityIssueUpdate" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "status" "FacilityIssueStatus" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FacilityIssueUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReservationChangeRequest_status_createdAt_idx" ON "ReservationChangeRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ReservationChangeRequest_reservationId_createdAt_idx" ON "ReservationChangeRequest"("reservationId", "createdAt");

-- CreateIndex
CREATE INDEX "FacilityIssue_reporterId_createdAt_idx" ON "FacilityIssue"("reporterId", "createdAt");

-- CreateIndex
CREATE INDEX "FacilityIssue_status_createdAt_idx" ON "FacilityIssue"("status", "createdAt");

-- CreateIndex
CREATE INDEX "FacilityIssueUpdate_issueId_createdAt_idx" ON "FacilityIssueUpdate"("issueId", "createdAt");

-- AddForeignKey
ALTER TABLE "ReservationChangeRequest" ADD CONSTRAINT "ReservationChangeRequest_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationChangeRequest" ADD CONSTRAINT "ReservationChangeRequest_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilityIssue" ADD CONSTRAINT "FacilityIssue_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilityIssue" ADD CONSTRAINT "FacilityIssue_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilityIssueUpdate" ADD CONSTRAINT "FacilityIssueUpdate_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "FacilityIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacilityIssueUpdate" ADD CONSTRAINT "FacilityIssueUpdate_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ReservationChangeRequest_one_pending" ON "ReservationChangeRequest" ("reservationId") WHERE "status" = 'PENDING';
