-- Item photos and pack sizes for the employee app; deliveries sent by staff for approval.
ALTER TABLE "Item" ADD COLUMN "imagePath" TEXT;
ALTER TABLE "StockEntry" ADD COLUMN "submittedAt" TIMESTAMP(3);

CREATE TABLE "ItemPack" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" DECIMAL(12,3) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ItemPack_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ItemPack_itemId_idx" ON "ItemPack"("itemId");

ALTER TABLE "ItemPack" ADD CONSTRAINT "ItemPack_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
