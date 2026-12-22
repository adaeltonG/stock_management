export type Role = "ADMIN" | "MANAGER" | "STAFF";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  active?: boolean;
  /** Building the user is limited to; null = can switch between all. */
  buildingId?: string | null;
  building?: { id: string; name: string } | null;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface Building {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
}

export interface Category {
  id: string;
  name: string;
  _count?: { items: number };
}

export interface Supplier {
  id: string;
  name: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  _count?: { items: number; stockEntries: number };
}

export interface ItemPack {
  id?: string;
  name: string;
  /** Single units in one pack. */
  size: string;
}

export interface Item {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  unit: string;
  categoryId: string | null;
  supplierId: string | null;
  category?: { id: string; name: string } | null;
  supplier?: { id: string; name: string } | null;
  costPrice: string;
  /** Quantity and reorder level in the building selected in the switcher. */
  quantity: string;
  reorderLevel: string;
  active: boolean;
  updatedAt: string;
  /** Photo token for the image URL; null when the item has no photo. */
  image: string | null;
  packs?: ItemPack[];
  /** True when offered in every building, including ones added later. */
  allBuildings?: boolean;
  /** The buildings it is offered in when allBuildings is false. */
  buildings?: { id: string; name: string }[];
  /** Stock in every building (item detail only). */
  stocks?: { quantity: string; reorderLevel: string; building: { id: string; name: string } }[];
}

export interface Movement {
  id: string;
  itemId: string;
  type: "IN" | "OUT" | "ADJUSTMENT" | "STOCKTAKE";
  quantity: string;
  quantityBefore: string;
  quantityAfter: string;
  unitCost: string | null;
  reason: string | null;
  reference: string | null;
  createdAt: string;
  item?: { id: string; name: string; sku?: string; unit: string; image?: string | null; packs?: { name: string; size: string }[] };
  user?: { id?: string; name: string } | null;
}

export interface StockEntryLine {
  id: string;
  itemId: string | null;
  description: string | null;
  /** Packs as on the invoice; stock goes up by quantity x packSize. */
  quantity: string;
  /** Price of one pack. */
  unitCost: string;
  /** Units in one pack (1 = singles). */
  packSize: string;
  /** Read from a photo without being able to cross-check it. */
  flagged?: boolean;
  item?: { id: string; name: string; sku: string; unit: string; costPrice: string; image?: string | null; packs?: ItemPack[] } | null;
}

export interface StockEntry {
  id: string;
  supplierId: string | null;
  supplier?: { id: string; name: string } | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  source: "MANUAL" | "INVOICE_SCAN";
  status: "DRAFT" | "POSTED";
  ocrText?: string | null;
  /** Totals printed on a scanned invoice. */
  invoiceNet?: string | null;
  invoiceVat?: string | null;
  invoiceTotal?: string | null;
  notes: string | null;
  total: string;
  hasImage?: boolean;
  createdBy?: { id: string; name: string } | null;
  postedAt: string | null;
  /** When an employee sent it for approval. */
  submittedAt?: string | null;
  createdAt: string;
  lines?: StockEntryLine[];
  _count?: { lines: number };
}

export interface StockTakeLine {
  id: string;
  itemId: string;
  expectedQty: string;
  countedQty: string | null;
  countedAt: string | null;
  countedBy?: { id: string; name: string } | null;
  item: {
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    unit: string;
    costPrice: string;
    quantity: string;
    category: { id: string; name: string } | null;
  };
}

export interface StockTake {
  id: string;
  name: string;
  status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  notes: string | null;
  createdAt: string;
  completedAt: string | null;
  startedBy?: { id: string; name: string } | null;
  completedBy?: { id: string; name: string } | null;
  lines?: StockTakeLine[];
  countedLines?: number;
  _count?: { lines: number };
}
