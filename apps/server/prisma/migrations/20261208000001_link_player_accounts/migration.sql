ALTER TABLE "Guest" ADD COLUMN "accountId" TEXT;
CREATE UNIQUE INDEX "Guest_accountId_key" ON "Guest"("accountId");
