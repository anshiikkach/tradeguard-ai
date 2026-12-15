"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Info } from "lucide-react";
import { cn } from "@/components/ui";

type T = { id: number; msg: string; tone: "ok" | "err" | "info" };
const Ctx = createContext<(msg: string, tone?: T["tone"]) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const push = useCallback((msg: string, tone: T["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setItems((i) => [...i, { id, msg, tone }]);
    setTimeout(() => setItems((i) => i.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cn("fade-in pointer-events-auto flex items-start gap-2 rounded-lg border bg-panel p-3 text-sm shadow-xl", t.tone === "ok" && "border-up/40", t.tone === "err" && "border-down/40", t.tone === "info" && "border-line")}>
            {t.tone === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-up" /> : t.tone === "err" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-down" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />}
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
