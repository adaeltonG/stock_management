-- Delivery lines keep the invoice's packs (e.g. 60 cases of 12); stock goes up by quantity x packSize.
ALTER TABLE "StockEntryLine" ADD COLUMN "packSize" DECIMAL(12,3) NOT NULL DEFAULT 1;
-- Lines read from a photo that could not be cross-checked.
ALTER TABLE "StockEntryLine" ADD COLUMN "flagged" BOOLEAN NOT NULL DEFAULT false;
-- Totals printed on a scanned invoice.
ALTER TABLE "StockEntry" ADD COLUMN "invoiceNet" DECIMAL(12,2);
ALTER TABLE "StockEntry" ADD COLUMN "invoiceVat" DECIMAL(12,2);
ALTER TABLE "StockEntry" ADD COLUMN "invoiceTotal" DECIMAL(12,2);
