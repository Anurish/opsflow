ALTER TABLE "Session" ADD COLUMN "previousDigest" TEXT;
CREATE UNIQUE INDEX "Session_previousDigest_key" ON "Session"("previousDigest");
