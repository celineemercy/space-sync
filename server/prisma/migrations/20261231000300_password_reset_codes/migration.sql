CREATE TABLE "PasswordResetCode" (
  "email" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "windowStartedAt" TIMESTAMP(3) NOT NULL,
  "sentCount" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "PasswordResetCode_pkey" PRIMARY KEY ("email")
);

CREATE INDEX "PasswordResetCode_windowStartedAt_idx" ON "PasswordResetCode"("windowStartedAt");
