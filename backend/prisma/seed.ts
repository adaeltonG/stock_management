import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin ${email} already exists, skipping.`);
  } else {
    await prisma.user.create({
      data: { name: "Administrator", email, role: "ADMIN", passwordHash: await bcrypt.hash(password, 12) },
    });
    console.log(`Created admin user ${email}`);
  }

  if (process.env.SEED_DEMO_DATA === "true" && (await prisma.item.count()) === 0) {
    const drinks = await prisma.category.create({ data: { name: "Drinks" } });
    const cleaning = await prisma.category.create({ data: { name: "Cleaning" } });
    const dry = await prisma.category.create({ data: { name: "Dry Goods" } });
    const supplier = await prisma.supplier.create({ data: { name: "ABC Wholesalers", phone: "000 000 0000" } });
    const demo = [
      { sku: "DRK-001", name: "Coca-Cola 330ml Can", barcode: "5449000000996", unit: "can", categoryId: drinks.id, costPrice: 0.65, quantity: 120, reorderLevel: 48 },
      { sku: "DRK-002", name: "Still Water 500ml", barcode: "5000112637922", unit: "bottle", categoryId: drinks.id, costPrice: 0.3, quantity: 30, reorderLevel: 48 },
      { sku: "CLN-001", name: "Dishwashing Liquid 5L", barcode: null, unit: "bottle", categoryId: cleaning.id, costPrice: 8.5, quantity: 6, reorderLevel: 2 },
      { sku: "CLN-002", name: "Paper Towel Roll", barcode: null, unit: "roll", categoryId: cleaning.id, costPrice: 1.2, quantity: 1, reorderLevel: 12 },
      { sku: "DRY-001", name: "White Sugar 2kg", barcode: "6001087340014", unit: "bag", categoryId: dry.id, costPrice: 2.1, quantity: 14, reorderLevel: 5 },
      { sku: "DRY-002", name: "Basmati Rice 10kg", barcode: null, unit: "bag", categoryId: dry.id, costPrice: 15.75, quantity: 4, reorderLevel: 2 },
    ];
    const admin = await prisma.user.findUniqueOrThrow({ where: { email } });
    // Buildings are created by the migration; demo stock goes into the first one.
    const buildings = await prisma.building.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    const first = buildings[0];
    for (const { quantity, reorderLevel, ...d } of demo) {
      const item = await prisma.item.create({ data: { ...d, supplierId: supplier.id } });
      await prisma.itemStock.createMany({
        data: buildings.map((b) => ({ itemId: item.id, buildingId: b.id, reorderLevel, quantity: b.id === first?.id ? quantity : 0 })),
      });
      if (first) {
        await prisma.stockMovement.create({
          data: { itemId: item.id, buildingId: first.id, type: "ADJUSTMENT", quantity, quantityBefore: 0, quantityAfter: quantity, unitCost: d.costPrice, reason: "Opening stock", userId: admin.id },
        });
      }
    }
    console.log("Added demo items");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
