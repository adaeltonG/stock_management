"use client";

import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

/** Renders a barcode as SVG: EAN-13/UPC when the code fits, otherwise Code 128. */
export function Barcode({ value, height = 50, fontSize = 14, width = 1.6 }: { value: string; height?: number; fontSize?: number; width?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    const format = /^\d{13}$/.test(value) ? "EAN13" : /^\d{12}$/.test(value) ? "UPC" : /^\d{8}$/.test(value) ? "EAN8" : "CODE128";
    try {
      JsBarcode(ref.current, value, { format, height, fontSize, width, margin: 4 });
    } catch {
      // Invalid checksum for EAN/UPC: fall back to Code 128.
      JsBarcode(ref.current, value, { format: "CODE128", height, fontSize, width, margin: 4 });
    }
  }, [value, height, fontSize, width]);
  return <svg ref={ref} className="max-w-full" />;
}
