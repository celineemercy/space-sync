ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "StudentRegistrationCode" (
    "email" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "sentCount" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "StudentRegistrationCode_pkey" PRIMARY KEY ("email")
);

CREATE INDEX "StudentRegistrationCode_windowStartedAt_idx" ON "StudentRegistrationCode"("windowStartedAt");
