-- End-of-day cash counts per branch (replaces cashier shifts for after-the-fact sales entry).
CREATE TABLE "cash_counts" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "expectedCash" DECIMAL(18,2) NOT NULL,
    "countedCash" DECIMAL(18,2) NOT NULL,
    "variance" DECIMAL(18,2) NOT NULL,
    "notes" TEXT,
    "countedById" UUID NOT NULL,
    "journalEntryId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cash_counts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cash_counts_journalEntryId_key" ON "cash_counts"("journalEntryId");
CREATE UNIQUE INDEX "cash_counts_branchId_date_key" ON "cash_counts"("branchId", "date");
CREATE INDEX "cash_counts_businessId_date_idx" ON "cash_counts"("businessId", "date");
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
