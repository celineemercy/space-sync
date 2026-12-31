ALTER TABLE "User"
  ADD COLUMN "fullName" TEXT,
  ADD COLUMN "studentId" TEXT;

CREATE INDEX "User_studentId_idx" ON "User"("studentId");
