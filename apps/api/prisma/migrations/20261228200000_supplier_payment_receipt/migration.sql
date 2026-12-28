-- AlterTable
ALTER TABLE "supplier_payments" ADD COLUMN     "goodsReceiptId" UUID;

-- CreateIndex
CREATE INDEX "supplier_payments_goodsReceiptId_idx" ON "supplier_payments"("goodsReceiptId");

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_goodsReceiptId_fkey" FOREIGN KEY ("goodsReceiptId") REFERENCES "goods_receipts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

