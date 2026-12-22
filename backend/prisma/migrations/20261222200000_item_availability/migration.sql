-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "allBuildings" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "_ItemAvailability" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ItemAvailability_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_ItemAvailability_B_index" ON "_ItemAvailability"("B");

-- AddForeignKey
ALTER TABLE "_ItemAvailability" ADD CONSTRAINT "_ItemAvailability_A_fkey" FOREIGN KEY ("A") REFERENCES "Building"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ItemAvailability" ADD CONSTRAINT "_ItemAvailability_B_fkey" FOREIGN KEY ("B") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

