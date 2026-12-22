"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";

/**
 * Small, dependency-free chart kit for the reports page.
 * Specs: thin marks, 4px rounded data ends on the baseline, 2px surface gaps,
 * hairline solid grid, dashed reference line, text in text colours (never series colours),
 * hover tooltips plus a screen-reader table for every chart.
 */

// Validated categorical order (identity), plus a neutral for "Other".
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
export const OTHER = "#a3a3a3";
export const BRAND = "#2f7a45";
export const BRAND_DARK = "#1d4e2d";
export const BLUE = "#257de0";

const INK = "#191919";
const INK_2 = "#666666";
const GRID = "#e7e7e7";
const AXIS = "#c2c2c2";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

export const compact = (v: number) =>
  Math.abs(v) >= 10_000
    ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(v)
    : v.toLocaleString(undefined, { maximumFractionDigits: 0 });

/* ---------------------------------------------------------------- Card */

export function ChartCard({
  title,
  subtitle,
  children,
  className,
  action,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={clsx("break-inside-avoid rounded-lg border border-gray-200 bg-white p-5", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-gray-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/* ---------------------------------------------------------------- Stat tile */

export function StatTile({ label, value, hint, tone = "default" }: { label: string; value: string; hint?: ReactNode; icon?: ReactNode; tone?: "default" | "warn" }) {
  return (
    <div className="break-inside-avoid rounded-lg border border-gray-200 bg-white px-5 py-4">
      <p className="flex items-center gap-2 text-[13px] text-gray-500">
        {tone === "warn" && <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />}
        {label}
      </p>
      <p className={clsx("mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.02em]", tone === "warn" ? "text-amber-800" : "text-gray-900")}>{value}</p>
      {hint && <p className="mt-2 text-xs text-gray-400">{hint}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Legend */

export function Legend({ items }: { items: { name: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600">
      {items.map((i) => (
        <span key={i.name} className="inline-flex items-center gap-1.5">
          {i.dashed ? (
            <span className="inline-block w-4 border-t-[1.5px] border-dashed" style={{ borderColor: INK_2 }} />
          ) : (
            <span className="inline-block size-2.5 rounded-sm" style={{ background: i.color }} />
          )}
          {i.name}
        </span>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Column chart */

export interface ColumnSeries {
  name: string;
  color: string;
  values: number[];
}

/** Vertical columns, one or more series side by side, with an optional dashed reference line. */
export function ColumnChart({
  categories,
  tooltipTitles,
  series,
  reference,
  format,
  height = 240,
  faded = [],
  label,
  axisPrefix = "",
}: {
  categories: string[];
  tooltipTitles?: string[];
  series: ColumnSeries[];
  reference?: { label: string; value: number };
  format: (v: number) => string;
  height?: number;
  /** Category indexes drawn lighter (e.g. the month still in progress). */
  faded?: number[];
  label: string;
  /** Put before the axis numbers, e.g. "£". */
  axisPrefix?: string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = height;
  const pad = { top: 14, right: reference ? 64 : 8, bottom: 26, left: 48 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(reference?.value ?? 0, ...series.flatMap((s) => s.values)));
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const slot = innerW / Math.max(1, categories.length);
  const groupW = Math.min(slot * 0.72, 30 * series.length + 2 * (series.length - 1));
  const barW = (groupW - 2 * (series.length - 1)) / series.length;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.ceil(categories.length / Math.max(1, Math.floor(innerW / 56)));

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      <svg width={W} height={H} role="img" aria-label={label} className="block">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} />
            <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill={INK_2} style={{ fontVariantNumeric: "tabular-nums" }}>
              {axisPrefix}
              {compact(t)}
            </text>
          </g>
        ))}
        {categories.map((c, i) => {
          const gx = pad.left + i * slot + (slot - groupW) / 2;
          return (
            <g key={c} opacity={hover !== null && hover !== i ? 0.55 : 1}>
              {series.map((s, si) => {
                const v = s.values[i] ?? 0;
                if (v <= 0) return null;
                const x = gx + si * (barW + 2);
                const top = y(v);
                const h = pad.top + innerH - top;
                const r = Math.min(4, barW / 2, h);
                return (
                  <path
                    key={s.name}
                    d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`}
                    fill={s.color}
                    fillOpacity={faded.includes(i) ? 0.45 : 1}
                  />
                );
              })}
            </g>
          );
        })}
        {reference && reference.value > 0 && (
          <g>
            <line x1={pad.left} x2={W - pad.right} y1={y(reference.value)} y2={y(reference.value)} stroke={INK_2} strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={W - pad.right + 6} y={y(reference.value) - 2} fontSize={11} fill={INK_2}>
              {reference.label}
            </text>
            <text x={W - pad.right + 6} y={y(reference.value) + 12} fontSize={11} fontWeight={600} fill={INK}>
              {axisPrefix}
              {compact(reference.value)}
            </text>
          </g>
        )}
        {categories.map((c, i) =>
          i % labelEvery === 0 ? (
            <text key={`l${c}`} x={pad.left + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize={11} fill={INK_2}>
              {c}
            </text>
          ) : null,
        )}
        {/* hit targets: the whole column slot */}
        {categories.map((c, i) => (
          <rect
            key={`h${c}`}
            x={pad.left + i * slot}
            y={pad.top}
            width={slot}
            height={innerH}
            fill="transparent"
            tabIndex={0}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onTouchStart={() => setHover(i)}
            aria-label={`${tooltipTitles?.[i] ?? c}: ${series.map((s) => `${s.name} ${format(s.values[i] ?? 0)}`).join(", ")}`}
          />
        ))}
      </svg>
      {hover !== null && (
        <Tooltip x={pad.left + hover * slot + slot / 2} y={y(Math.max(...series.map((s) => s.values[hover] ?? 0)))} containerWidth={W}>
          <p className="mb-1 font-semibold">{tooltipTitles?.[hover] ?? categories[hover]}</p>
          {series.map((s) => (
            <p key={s.name} className="flex items-center gap-2">
              <span className="inline-block size-2 rounded-sm" style={{ background: s.color }} />
              <span className="text-gray-300">{s.name}</span>
              <span className="ml-auto pl-3 font-semibold">{format(s.values[hover] ?? 0)}</span>
            </p>
          ))}
        </Tooltip>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th />
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {categories.map((c, i) => (
            <tr key={c}>
              <th>{tooltipTitles?.[i] ?? c}</th>
              {series.map((s) => (
                <td key={s.name}>{format(s.values[i] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tooltip({ x, y, containerWidth, children }: { x: number; y: number; containerWidth: number; children: ReactNode }) {
  // Keep the tooltip inside the card.
  const left = Math.min(Math.max(x, 90), containerWidth - 90);
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-40 -translate-x-1/2 -translate-y-full rounded-lg bg-gray-900 px-3 py-2 text-xs text-white shadow-lg"
      style={{ left, top: Math.max(0, y - 8) }}
    >
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- Donut */

/** Part-to-whole donut: at most 6 slices + "Other", always with a labelled legend. */
export function DonutChart({
  data,
  format,
  centerLabel,
  label,
}: {
  data: { name: string; value: number }[];
  format: (v: number) => string;
  centerLabel: string;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const size = 200;
  const r = 90;
  const inner = 58;
  const c = size / 2;
  const colorOf = (i: number, name: string) => (name === "Other" ? OTHER : SERIES[i % SERIES.length]);

  if (total <= 0) return <p className="py-12 text-center text-sm text-gray-500">No data for this period.</p>;

  // Start at 12 o'clock; each slice starts where the previous ones end.
  const arcs = data.map((d, i) => {
    const before = data.slice(0, i).reduce((s, x) => s + x.value, 0);
    const a0 = -Math.PI / 2 + (before / total) * Math.PI * 2;
    const a1 = a0 + (d.value / total) * Math.PI * 2;
    return { ...d, a0, a1, color: colorOf(i, d.name) };
  });

  const arcPath = (a0: number, a1: number, ro: number, ri: number) => {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4; // full circle
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad: number, a: number) => `${c + rad * Math.cos(a)},${c + rad * Math.sin(a)}`;
    return `M${p(ro, a0)} A${ro},${ro} 0 ${large} 1 ${p(ro, a1)} L${p(ri, a1)} A${ri},${ri} 0 ${large} 0 ${p(ri, a0)} Z`;
  };

  const focus = hover !== null ? arcs[hover] : null;

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative shrink-0" onMouseLeave={() => setHover(null)}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
          {arcs.map((a, i) => (
            <path
              key={a.name}
              d={arcPath(a.a0, a.a1, hover === i ? r + 4 : r, inner)}
              fill={a.color}
              stroke="#ffffff"
              strokeWidth={2}
              opacity={hover !== null && hover !== i ? 0.45 : 1}
              tabIndex={0}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onTouchStart={() => setHover(i)}
              className="cursor-pointer outline-none transition-opacity"
              aria-label={`${a.name}: ${format(a.value)}, ${Math.round((a.value / total) * 100)}%`}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="max-w-[110px] truncate text-xs text-gray-500">{focus ? focus.name : centerLabel}</span>
          <span className="text-lg font-semibold text-gray-900">{format(focus ? focus.value : total)}</span>
          {focus && <span className="text-xs text-gray-500">{Math.round((focus.value / total) * 100)}%</span>}
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-1.5">
        {arcs.map((a, i) => (
          <li
            key={a.name}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className={clsx("flex items-center gap-2 rounded-md px-2 py-1 text-sm", hover === i && "bg-gray-50")}
          >
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: a.color }} />
            <span className="min-w-0 flex-1 truncate text-gray-700">{a.name}</span>
            <span className="tabular-nums text-gray-900">{format(a.value)}</span>
            <span className="w-10 text-right tabular-nums text-gray-500">{Math.round((a.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------------- Ranked bars */

/** Horizontal bars, largest first: best for "most used" rankings. */
export function RankedBars({
  rows,
  format,
  color = BRAND,
}: {
  rows: { key: string; label: string; value: number; detail?: string; href?: string }[];
  format: (v: number) => string;
  color?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-12 text-center text-sm text-gray-500">No usage in this period.</p>;
  return (
    <ol className="space-y-3">
      {rows.map((r, i) => {
        const name = (
          <span className="truncate text-sm font-medium text-gray-800 group-hover:text-brand-700">
            <span className="mr-2 text-gray-400 tabular-nums">{i + 1}.</span>
            {r.label}
          </span>
        );
        return (
          <li key={r.key} className="group" title={r.detail}>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              {r.href ? (
                <Link href={r.href} className="min-w-0 truncate">
                  {name}
                </Link>
              ) : (
                name
              )}
              {r.detail && <span className="shrink-0 text-xs text-gray-500">{r.detail}</span>}
            </div>
            <div className="flex items-center gap-2">
              <div className="h-2.5 flex-1 rounded-r bg-transparent">
                <div className="h-full rounded-r" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, background: color }} />
              </div>
              <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900">{format(r.value)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
