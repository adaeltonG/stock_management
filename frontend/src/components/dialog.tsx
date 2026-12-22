"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button, Input } from "@/components/ui";

type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, and Cancel gets the focus so Enter doesn't delete by accident. */
  danger?: boolean;
};

type PromptOptions = {
  title: string;
  message?: ReactNode;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
};

type Request =
  | ({ kind: "confirm"; resolve: (ok: boolean) => void } & ConfirmOptions)
  | ({ kind: "prompt"; resolve: (value: string | null) => void } & PromptOptions);

type Dialogs = {
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  /** Resolves to the trimmed text, or null when cancelled. */
  prompt: (o: PromptOptions) => Promise<string | null>;
};

const DialogCtx = createContext<Dialogs>({
  confirm: async () => false,
  prompt: async () => null,
});

export function DialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Request | null>(null);
  const [value, setValue] = useState("");
  const returnFocus = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const current = useRef<Request | null>(null);

  const open = useCallback((r: Request) => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setValue(r.kind === "prompt" ? (r.defaultValue ?? "") : "");
    // A second dialog replaces the first; the first counts as cancelled.
    const prev = current.current;
    if (prev?.kind === "confirm") prev.resolve(false);
    else if (prev?.kind === "prompt") prev.resolve(null);
    current.current = r;
    setReq(r);
  }, []);

  const dialogs = useMemo<Dialogs>(
    () => ({
      confirm: (o) => new Promise((resolve) => open({ kind: "confirm", resolve, ...o })),
      prompt: (o) => new Promise((resolve) => open({ kind: "prompt", resolve, ...o })),
    }),
    [open],
  );

  const close = useCallback(
    (ok: boolean) => {
      if (!req) return;
      if (req.kind === "confirm") req.resolve(ok);
      else req.resolve(ok && value.trim() ? value.trim() : null);
      current.current = null;
      setReq(null);
      returnFocus.current?.focus?.();
    },
    [req, value],
  );

  // Escape cancels and Tab stays inside the dialog. Listening in the capture phase
  // stops a Modal underneath from also closing on the same Escape.
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        close(false);
      } else if (e.key === "Tab" && box.current) {
        const els = box.current.querySelectorAll<HTMLElement>("input, button:not([disabled])");
        if (!els.length) return;
        const first = els[0];
        const last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [req, close]);

  function submit(e: FormEvent) {
    e.preventDefault();
    close(true);
  }

  const isPrompt = req?.kind === "prompt";
  const danger = req?.kind === "confirm" && req.danger;

  return (
    <DialogCtx.Provider value={dialogs}>
      {children}
      {req && (
        <div className="no-print dialog-backdrop fixed inset-0 z-[90] flex items-center justify-center bg-gray-950/40 p-4" onMouseDown={() => close(false)}>
          <div
            ref={box}
            role={isPrompt ? "dialog" : "alertdialog"}
            aria-modal="true"
            aria-labelledby="app-dialog-title"
            onMouseDown={(e) => e.stopPropagation()}
            className="dialog-panel w-full max-w-sm rounded-xl bg-white shadow-2xl ring-1 ring-black/5"
          >
            <form onSubmit={submit}>
              <div className="flex gap-3.5 px-5 pb-4 pt-5">
                {danger && (
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700">
                    <AlertTriangle className="size-[18px]" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 id="app-dialog-title" className="text-[17px] font-semibold tracking-tight text-gray-900">
                    {req.title}
                  </h2>
                  {req.message && <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{req.message}</p>}
                  {isPrompt && (
                    <Input
                      autoFocus
                      className="mt-3.5"
                      value={value}
                      placeholder={req.placeholder}
                      aria-labelledby="app-dialog-title"
                      onChange={(e) => setValue(e.target.value)}
                      onFocus={(e) => e.target.select()}
                    />
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 rounded-b-xl border-t border-gray-100 bg-gray-50/70 px-5 py-3">
                <Button type="button" variant="outline" autoFocus={!!danger} onClick={() => close(false)}>
                  {(req.kind === "confirm" && req.cancelLabel) || "Cancel"}
                </Button>
                <Button
                  type="submit"
                  variant={danger ? "danger" : "primary"}
                  autoFocus={!isPrompt && !danger}
                  disabled={isPrompt && !value.trim()}
                >
                  {req.confirmLabel ?? (isPrompt ? "Save" : "OK")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DialogCtx.Provider>
  );
}

export const useDialog = () => useContext(DialogCtx);
