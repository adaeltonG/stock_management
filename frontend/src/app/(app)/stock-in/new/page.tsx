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
        <ArrowLeft className="size-4" /> Stock in
      </Link>
      <PageHeader title="Receive a delivery" subtitle="Enter what arrived. Stock is only updated when you press “Add to stock”." />
      <EntryEditor />
    </RequireRole>
  );
}
