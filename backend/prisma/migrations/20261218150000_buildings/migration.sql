-- Two buildings with separate stock rooms. Items stay shared; stock levels move to ItemStock.
-- Everything recorded so far belongs to The Tower.

-- Buildings
CREATE TABLE "Building" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Building_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Building_name_key" ON "Building"("name");

INSERT INTO "Building" ("id", "name", "sortOrder", "updatedAt") VALUES
    ('bld_the_tower', 'The Tower', 1, CURRENT_TIMESTAMP),
    ('bld_ai_center', 'AI Center', 2, CURRENT_TIMESTAMP);

-- Per-building stock
CREATE TABLE "ItemStock" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "reorderLevel" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemStock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ItemStock_itemId_buildingId_key" ON "ItemStock"("itemId", "buildingId");
CREATE INDEX "ItemStock_buildingId_idx" ON "ItemStock"("buildingId");

-- The Tower keeps today's quantities; AI Center starts at zero with the same reorder levels.
INSERT INTO "ItemStock" ("id", "itemId", "buildingId", "quantity", "reorderLevel", "updatedAt")
SELECT 'stk_' || md5(i."id" || b."id"), i."id", b."id",
       CASE WHEN b."id" = 'bld_the_tower' THEN i."quantity" ELSE 0 END,
       i."reorderLevel",
       CURRENT_TIMESTAMP
FROM "Item" i CROSS JOIN "Building" b;

ALTER TABLE "Item" DROP COLUMN "quantity",
DROP COLUMN "reorderLevel";

-- Tag existing records with The Tower
ALTER TABLE "StockMovement" ADD COLUMN "buildingId" TEXT;
UPDATE "StockMovement" SET "buildingId" = 'bld_the_tower';
ALTER TABLE "StockMovement" ALTER COLUMN "buildingId" SET NOT NULL;

ALTER TABLE "StockEntry" ADD COLUMN "buildingId" TEXT;
UPDATE "StockEntry" SET "buildingId" = 'bld_the_tower';
ALTER TABLE "StockEntry" ALTER COLUMN "buildingId" SET NOT NULL;

ALTER TABLE "StockTake" ADD COLUMN "buildingId" TEXT;
UPDATE "StockTake" SET "buildingId" = 'bld_the_tower';
ALTER TABLE "StockTake" ALTER COLUMN "buildingId" SET NOT NULL;

-- Users without a building can switch between all of them.
ALTER TABLE "User" ADD COLUMN "buildingId" TEXT;

CREATE INDEX "StockEntry_buildingId_idx" ON "StockEntry"("buildingId");
CREATE INDEX "StockMovement_buildingId_createdAt_idx" ON "StockMovement"("buildingId", "createdAt");
CREATE INDEX "StockTake_buildingId_idx" ON "StockTake"("buildingId");

ALTER TABLE "User" ADD CONSTRAINT "User_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ItemStock" ADD CONSTRAINT "ItemStock_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ItemStock" ADD CONSTRAINT "ItemStock_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockEntry" ADD CONSTRAINT "StockEntry_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockTake" ADD CONSTRAINT "StockTake_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
