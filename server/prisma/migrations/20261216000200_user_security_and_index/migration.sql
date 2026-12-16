-- Add passwordChangedAt for Bearer JWT invalidation after password change/reset
ALTER TABLE "User" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);

-- Add composite index for AdminUsers directory queries (role filter + email sort)
CREATE INDEX "User_role_email_idx" ON "User"("role", "email");
