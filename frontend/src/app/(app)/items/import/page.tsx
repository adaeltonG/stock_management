"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Link2, Upload } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { withBase } from "@/lib/base";
import { Badge, Button, Card, Field, Input, PageHeader, Select, Table } from "@/components/ui";
import { RequireRole } from "@/components/Shell";
import { useToast } from "@/components/toast";

type FieldDef = { key: string; label: string; required: boolean };
type ReadResult = { headers: string[]; rows: string[][]; mapping: Record<string, number>; fields: FieldDef[] };
type RowResult = { row: number; name: string; action: "create" | "update" | "skip"; errors: string[]; quantityChange?: number };
type CommitResult = { results: RowResult[]; summary: { create: number; update: number; skip: number }; applied: boolean };

export default function ImportPage() {
  const toast = useToast();
  const [source, setSource] = useState<"file" | "sheet">("file");
  const [file, setFile] = useState<File | null>(null);
  const [sheetUrl, setSheetUrl] = useState("");
  const [table, setTable] = useState<ReadResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [updateQuantities, setUpdateQuantities] = useState(false);
  const [check, setCheck] = useState<CommitResult | null>(null);
  const [done, setDone] = useState<CommitResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function read() {
    setBusy(true);
    setCheck(null);
    setDone(null);
    try {
      const form = new FormData();
      if (source === "file" && file) form.append("file", file);
      else form.append("sheetUrl", sheetUrl);
      const res = await api<ReadResult>("/imports/read", { form });
      setTable(res);
      setMapping(res.mapping);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const mappedRows = () =>
    (table?.rows ?? []).map((cells) => {
      const obj: Record<string, string> = {};
      for (const [field, idx] of Object.entries(mapping)) if (idx >= 0) obj[field] = cells[idx] ?? "";
      return obj;
    });

  async function commit(dryRun: boolean) {
    if (mapping.name === undefined || mapping.name < 0) {
      toast("Choose which column holds the item name", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await api<CommitResult>("/imports/commit", { body: { rows: mappedRows(), updateQuantities, dryRun } });
      if (dryRun) setCheck(res);
      else {
        setDone(res);
        toast(`Imported: ${res.summary.create} added, ${res.summary.update} updated`);
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setTable(null);
    setCheck(null);
    setDone(null);
    setFile(null);
  };

  return (
    <RequireRole min="MANAGER">
      <Link href="/items" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
        <ArrowLeft className="size-4" /> Items
      </Link>
      <PageHeader
        title="Import items"
        subtitle="Add or update many items at once from Excel, CSV or Google Sheets."
        actions={
          <a href={withBase("/api/imports/template")}>
            <Button variant="outline">
              <Download className="size-4" /> Download template
            </Button>
          </a>
        }
      />

      {done ? (
        <Card className="p-8 text-center">
          <CheckCircle2 className="mx-auto mb-3 size-12 text-brand-600" />
          <h2 className="text-xl font-bold">Import complete</h2>
          <p className="mt-2 text-gray-600">
            {done.summary.create} items added, {done.summary.update} updated, {done.summary.skip} skipped.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Button variant="outline" onClick={reset}>
              Import another
            </Button>
            <Link href="/items">
              <Button>View items</Button>
            </Link>
          </div>
        </Card>
      ) : !table ? (
        <Card className="p-6">
          <div className="mb-6 grid gap-3 sm:grid-cols-2">
            {(
              [
                ["file", FileSpreadsheet, "Excel or CSV file", "Upload an .xlsx or .csv file"],
                ["sheet", Link2, "Google Sheets link", "Paste a link to a shared sheet"],
              ] as const
            ).map(([key, Icon, title, sub]) => (
              <button
                key={key}
                onClick={() => setSource(key)}
                className={`flex items-center gap-4 rounded-xl border-2 p-4 text-left transition ${source === key ? "border-brand-600 bg-brand-50" : "border-gray-200 hover:border-gray-300"}`}
              >
                <Icon className={`size-8 ${source === key ? "text-brand-700" : "text-gray-400"}`} />
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="text-sm text-gray-500">{sub}</span>
                </span>
              </button>
            ))}
          </div>

          {source === "file" ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 px-6 py-10 text-center hover:border-brand-500 hover:bg-brand-50/40">
              <Upload className="mb-2 size-8 text-gray-400" />
              <span className="font-medium">{file ? file.name : "Choose a file"}</span>
              <span className="text-sm text-gray-500">.xlsx or .csv, first row must be the column headings</span>
              <input type="file" accept=".xlsx,.csv,text/csv" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          ) : (
            <Field
              label="Google Sheets link"
              hint={'In Google Sheets: Share → General access → "Anyone with the link" (Viewer). The tab shown in the link is imported.'}
            >
              <Input placeholder="https://docs.google.com/spreadsheets/d/…" value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} />
            </Field>
          )}

          <div className="mt-6 flex justify-end">
            <Button size="lg" onClick={read} loading={busy} disabled={source === "file" ? !file : !sheetUrl.trim()}>
              Continue
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Card className="mb-6 p-6">
            <h2 className="font-semibold">Match your columns</h2>
            <p className="mb-4 text-sm text-gray-500">
              {table.rows.length} rows found. We guessed which column is which; change anything that&apos;s wrong.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {table.fields.map((f) => (
                <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`}>
                  <Select
                    value={mapping[f.key] ?? -1}
                    onChange={(e) => {
                      setCheck(null);
                      setMapping((m) => ({ ...m, [f.key]: Number(e.target.value) }));
                    }}
                  >
                    <option value={-1}>— not in file —</option>
                    {table.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
            <label className="mt-5 flex items-start gap-3 rounded-lg bg-gray-50 p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-5 accent-brand-700"
                checked={updateQuantities}
                onChange={(e) => {
                  setUpdateQuantities(e.target.checked);
                  setCheck(null);
                }}
              />
              <span>
                <span className="font-medium">Overwrite stock quantities of existing items</span>
                <span className="block text-gray-500">
                  New items always get the quantity from the file. Tick this to also set existing items to the file&apos;s quantity (recorded as an adjustment).
                </span>
              </span>
            </label>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={reset}>
                Start over
              </Button>
              <Button variant="secondary" onClick={() => commit(true)} loading={busy && !check}>
                Check rows
              </Button>
              <Button onClick={() => commit(false)} loading={busy && !!check} disabled={!check || check.summary.create + check.summary.update === 0}>
                Import {check ? check.summary.create + check.summary.update : ""} items
              </Button>
            </div>
          </Card>

          {check && (
            <Card>
              <div className="flex flex-wrap gap-3 border-b border-gray-100 p-4 text-sm">
                <Badge color="green">{check.summary.create} new</Badge>
                <Badge color="blue">{check.summary.update} update</Badge>
                {check.summary.skip > 0 && <Badge color="red">{check.summary.skip} with problems (skipped)</Badge>}
              </div>
              <Table>
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Item</th>
                    <th>Action</th>
                    <th className="text-right">Qty change</th>
                    <th>Problems</th>
                  </tr>
                </thead>
                <tbody>
                  {[...check.results]
                    .sort((a, b) => Number(b.action === "skip") - Number(a.action === "skip"))
                    .slice(0, 500)
                    .map((r) => (
                      <tr key={r.row}>
                        <td className="text-gray-500">{r.row}</td>
                        <td className="font-medium">{r.name || "—"}</td>
                        <td>
                          <Badge color={r.action === "create" ? "green" : r.action === "update" ? "blue" : "red"}>{r.action}</Badge>
                        </td>
                        <td className="text-right tabular-nums">{r.quantityChange ? (r.quantityChange > 0 ? "+" : "") + r.quantityChange : ""}</td>
                        <td className="text-red-600">{r.errors.join("; ")}</td>
                      </tr>
                    ))}
                </tbody>
              </Table>
            </Card>
          )}
        </>
      )}
    </RequireRole>
  );
}
