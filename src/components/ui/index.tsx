"use client";
import { Loader2 } from "lucide-react";
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import clsx from "clsx";

export const cn = clsx;

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("rounded-xl border border-line bg-panel p-4", className)}>{children}</section>;
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">{children}</h2>
      {right}
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "up" | "down" | "warn"; busy?: boolean; size?: "sm" | "md" };
export function Button({ variant = "ghost", busy, size = "md", className, children, disabled, ...p }: BtnProps) {
  const v = {
    primary: "bg-accent text-slate-950 hover:bg-sky-300",
    up: "bg-up text-slate-950 hover:bg-green-400",
    down: "bg-down text-white hover:bg-red-400",
    warn: "bg-warn text-slate-950 hover:bg-amber-300",
    ghost: "border border-line bg-panel2 text-fg hover:border-accent/60",
  }[variant];
  return (
    <button
      {...p}
      disabled={disabled || busy}
      className={cn("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50", size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm", v, className)}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Badge({ tone = "muted", children, className }: { tone?: "up" | "down" | "warn" | "accent" | "muted"; children: ReactNode; className?: string }) {
  const t = {
    up: "bg-up/15 text-up border-up/30",
    down: "bg-down/15 text-down border-down/30",
    warn: "bg-warn/15 text-warn border-warn/30",
    accent: "bg-accent/15 text-accent border-accent/30",
    muted: "bg-panel2 text-muted border-line",
  }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap", t, className)}>{children}</span>;
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-5 w-full", className)} />;

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center">
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted">{hint}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-down/30 bg-down/5 py-8 text-center">
      <p className="text-sm text-down">{message}</p>
      {onRetry && <Button onClick={onRetry} size="sm">Try again</Button>}
    </div>
  );
}

export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={title} className="fade-in w-full max-w-md rounded-xl border border-line bg-panel p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-lg font-semibold">{title}</h3>
        <div className="text-sm text-muted">{children}</div>
        {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Pnl({ value, children, className }: { value: number; children: ReactNode; className?: string }) {
  return <span className={cn(value > 0 ? "text-up" : value < 0 ? "text-down" : "text-muted", className)}>{children}</span>;
}

export const inputCls = "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent";

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "up" | "down" | "warn" }) {
  return (
    <Card>
      <p className="text-xs tracking-wide text-muted uppercase">{label}</p>
      <p className={cn("mt-1 text-lg font-semibold tabular-nums sm:text-xl", tone === "up" && "text-up", tone === "down" && "text-down", tone === "warn" && "text-warn")}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </Card>
  );
}
