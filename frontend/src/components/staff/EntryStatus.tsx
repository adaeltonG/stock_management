import type { StockEntry } from "@/lib/types";
import { Badge } from "@/components/ui";

/** Where a delivery an employee scanned has got to. */
export function EntryStatus({ entry }: { entry: StockEntry }) {
  if (entry.status === "POSTED") return <Badge color="green">Added to stock</Badge>;
  if (entry.submittedAt) return <Badge color="amber">Waiting for approval</Badge>;
  return <Badge color="gray">Not sent yet</Badge>;
}
