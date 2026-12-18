"use client";

import { useEffect, useRef, useState } from "react";
import { CameraOff, SwitchCamera } from "lucide-react";
import type { IScannerControls } from "@zxing/browser";

/** Short beep + vibration as scan feedback. */
export function scanFeedback(ok = true) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 1250 : 300;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.08 : 0.25));
    osc.onended = () => ctx.close();
  } catch {
    /* audio not available */
  }
  navigator.vibrate?.(ok ? 40 : [80, 50, 80]);
}

/**
 * Live camera barcode scanner (EAN/UPC/Code128/QR...). Works on iPad/iPhone Safari and Android Chrome.
 * Browsers only allow the camera on HTTPS (or localhost).
 */
export function CameraScanner({ onScan, paused = false }: { onScan: (code: string) => void; paused?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  const pausedRef = useRef(paused);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const [error, setError] = useState<string | null>(() =>
    window.isSecureContext ? null : "The camera only works when the site is opened over HTTPS. Use a handheld scanner or type the code instead.",
  );
  const [facing, setFacing] = useState<"environment" | "user">("environment");

  useEffect(() => {
    onScanRef.current = onScan;
    pausedRef.current = paused;
  }, [onScan, paused]);

  useEffect(() => {
    if (!window.isSecureContext) return;
    let controls: IScannerControls | undefined;
    let cancelled = false;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 120 });
        if (cancelled || !videoRef.current) return;
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          videoRef.current,
          (result) => {
            if (!result || pausedRef.current) return;
            const code = result.getText().trim();
            const now = Date.now();
            // Ignore the same code seen again within 1.5s (the camera sees it many times per second).
            if (code === last.current.code && now - last.current.at < 1500) return;
            last.current = { code, at: now };
            onScanRef.current(code);
          },
        );
        if (cancelled) controls.stop();
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(
          name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access for this site in your browser settings."
            : "Could not start the camera on this device.",
        );
      }
    })();
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [facing]);

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl bg-gray-100 p-6 text-center text-sm text-gray-600">
        <CameraOff className="size-8 text-gray-400" />
        {error}
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl bg-black">
      <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
      {/* aiming guide */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="h-1/3 w-3/4 rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
        <div className="absolute h-0.5 w-3/4 animate-pulse bg-red-500/80" />
      </div>
      <button
        type="button"
        onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
        className="absolute right-3 top-3 rounded-full bg-black/50 p-2.5 text-white"
        aria-label="Switch camera"
      >
        <SwitchCamera className="size-5" />
      </button>
    </div>
  );
}

/**
 * Handheld USB/Bluetooth barcode scanners act like a keyboard: they "type" the code very fast and press Enter.
 * This hook picks those up anywhere on the page, as long as the user isn't typing in a text field.
 */
export function useKeyboardScanner(onScan: (code: string) => void, enabled = true) {
  const ref = useRef(onScan);
  useEffect(() => {
    ref.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;
    let buffer = "";
    let lastTime = 0;
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const editable = t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
      if (editable && !t.dataset.scanner) return;
      const now = performance.now();
      if (now - lastTime > 80) buffer = ""; // humans type slower than scanners
      lastTime = now;
      if (e.key === "Enter") {
        if (buffer.length >= 3) {
          e.preventDefault();
          ref.current(buffer);
        }
        buffer = "";
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [enabled]);
}
