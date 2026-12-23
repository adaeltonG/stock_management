"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EntryEditor } from "@/components/EntryEditor";
import { PageHeader } from "@/components/ui";
import { RequireRole } from "@/components/Shell";

export default function NewStockInPage() {
  return (
    <RequireRole min="MANAGER">
      <Link href="/stock-in" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
        <ArrowLeft className="size-4" /> Deliveries
      </Link>
      <PageHeader title="Receive a delivery" />
      <EntryEditor />
    </RequireRole>
  );
}
