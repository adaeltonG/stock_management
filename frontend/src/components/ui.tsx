"use client";

import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Loader2, Pencil, SquareCheck, X, type LucideIcon } from "lucide-react";
import { movementLabel } from "@/lib/format";

type Variant = "primary" | "secondary" | "danger" | "ghost" | "outline";
type Size = "sm" | "md" | "lg" | "xl";

const variants: Record<Variant, string> = {
  primary: "bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900",
  secondary: "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200 hover:bg-brand-100 active:bg-brand-200",
  outline: "border border-gray-300 bg-white text-gray-800 hover:border-gray-400 hover:bg-gray-50 active:bg-gray-100",
  danger: "bg-red-700 text-white hover:bg-red-800 active:bg-red-900",
  ghost: "text-gray-700 hover:bg-gray-200/60 active:bg-gray-200",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-sm gap-1.5",
  md: "h-11 short:h-9 px-4 text-sm gap-2",
  lg: "h-12 short:h-10 px-5 text-base gap-2",
  xl: "h-16 px-6 text-lg gap-3",
};

export function Button({
  variant = "primary",
  size = "md",
  loading,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex select-none items-center justify-center rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

/** Full width unless the caller sets its own width (e.g. w-auto). */
const width = (className?: string) => (/(^|\s)(w-|min-w-|max-w-)/.test(className ?? "") ? "" : "w-full");

const fieldBase =
  "rounded-md border border-gray-300 bg-white px-3 text-gray-900 placeholder:text-gray-400 hover:border-gray-400 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15 disabled:bg-gray-50";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(fieldBase, width(className), "h-11 short:h-9", className)} />;
}

/** Number box for an amount in pounds, with a £ in front. */
export function MoneyInput({ className, wrapperClassName, ...props }: InputHTMLAttributes<HTMLInputElement> & { wrapperClassName?: string }) {
  return (
    <div className={clsx("relative", wrapperClassName)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden>
        £
      </span>
      <Input type="number" inputMode="decimal" step="0.01" min="0" {...props} className={clsx("pl-7", className)} />
    </div>
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={clsx(fieldBase, width(className), "h-11 short:h-9 pr-8", className)}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={clsx(fieldBase, width(className), "py-2", className)} />;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-medium text-gray-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("rounded-lg border border-gray-200 bg-white", className)}>{children}</div>;
}

/** `flush`: no rule underneath, for pages that put tabs right below the header. */
export function PageHeader({ title, subtitle, actions, flush }: { title: string; subtitle?: ReactNode; actions?: ReactNode; flush?: boolean }) {
  return (
    <div className={clsx("flex flex-wrap items-end justify-between gap-4", flush ? "mb-4" : "mb-6 border-b border-gray-200 pb-4 short:mb-4 short:pb-3")}>
      <div>
        <h1 className="text-[26px] short:text-[22px] font-semibold leading-tight tracking-[-0.02em] text-gray-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const badgeColors = {
  green: "bg-brand-50 text-brand-800 ring-brand-200 [--dot:var(--color-brand-600)]",
  gray: "bg-gray-50 text-gray-700 ring-gray-200 [--dot:var(--color-gray-400)]",
  red: "bg-red-50 text-red-800 ring-red-200 [--dot:var(--color-red-600)]",
  amber: "bg-amber-50 text-amber-900 ring-amber-200 [--dot:var(--color-amber-500)]",
  blue: "bg-sky-50 text-sky-900 ring-sky-200 [--dot:var(--color-sky-600)]",
};

export function Badge({ color = "gray", icon: Icon, children }: { color?: keyof typeof badgeColors; icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset", badgeColors[color])}>
      {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={2.25} aria-hidden /> : <span className="size-1.5 rounded-full bg-(--dot)" aria-hidden />}
      {children}
    </span>
  );
}

const movementStyle: Record<string, { color: keyof typeof badgeColors; icon: LucideIcon }> = {
  IN: { color: "green", icon: ArrowDown },
  OUT: { color: "amber", icon: ArrowUp },
  ADJUSTMENT: { color: "blue", icon: Pencil },
  STOCKTAKE: { color: "blue", icon: SquareCheck },
};

/** The chip for a stock movement: ↓ Received, ↑ Taken out, ✎ Adjustment, ☑ Stock take. */
export function MovementBadge({ type }: { type: string }) {
  const style = movementStyle[type] ?? { color: "gray" as const, icon: undefined };
  return (
    <Badge color={style.color} icon={style.icon}>
      {movementLabel[type] ?? type}
    </Badge>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("size-6 animate-spin text-brand-700", className)} />;
}

export function Loading() {
  return (
    <div className="flex justify-center py-16">
      <Spinner />
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-gray-400">{icon}</div>}
      <p className="font-semibold text-gray-700">{title}</p>
      {children && <div className="mt-1 text-sm text-gray-500">{children}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-950/35 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={clsx(
          "flex max-h-[92vh] w-full flex-col rounded-t-xl bg-white shadow-2xl ring-1 ring-black/5 sm:rounded-xl",
          wide ? "sm:max-w-3xl lg:max-w-4xl" : "sm:max-w-lg",
        )}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4 short:py-2.5">
          <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 short:py-3">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3 short:py-2.5">{footer}</div>}
      </div>
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-x-auto", className)}>
      <table className="w-full text-left text-sm [&_td]:px-4 [&_td]:py-3 short:[&_td]:py-2 [&_th]:px-4 [&_th]:py-2.5 [&_th]:whitespace-nowrap short:[&_th]:py-2 [&_th]:text-[12px] [&_th]:font-medium [&_th]:text-gray-500 [&_thead]:border-b [&_thead]:border-gray-200 [&_thead]:bg-gray-50/70 [&_tbody_tr]:border-b [&_tbody_tr]:border-gray-100 [&_tbody_tr:last-child]:border-0 [&_tbody_tr:hover]:bg-gray-50/60">
        {children}
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

/** Debounce a changing value (for search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
