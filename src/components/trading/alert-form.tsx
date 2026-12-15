"use client";
import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { api } from "@/lib/client";
import { SYMBOLS } from "@/config/stocks";
import { formatInr } from "@/lib/money";
import { Button, inputCls } from "@/components/ui";
import { useToast } from "@/components/ui/toast";

/** Set a price-target alert: M91 alerts you when the (simulated) price reaches your target. */
export function AlertForm({ symbol, currentPrice, defaultSide = "BUY", defaultQty = "", onCreated }: { symbol?: string; currentPrice?: number; defaultSide?: "BUY" | "SELL"; defaultQty?: string; onCreated?: () => void }) {
  const toast = useToast();
  const [sym, setSym] = useState(symbol ?? SYMBOLS[0]);
  const [side, setSide] = useState<"BUY" | "SELL">(defaultSide);
  const [dir, setDir] = useState<"BELOW" | "ABOVE">(defaultSide === "BUY" ? "BELOW" : "ABOVE");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState(defaultQty);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (symbol) setSym(symbol);
  }, [symbol]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSide(defaultSide);
    setDir(defaultSide === "BUY" ? "BELOW" : "ABOVE");
  }, [defaultSide]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQty(defaultQty);
  }, [defaultQty]);

  async function submit() {
    const p = Math.round(Number(price) * 100);
    if (!(p > 0)) return toast("Enter a target price greater than zero.", "err");
    const q = qty ? Number(qty) : undefined;
    if (q !== undefined && (!Number.isInteger(q) || q <= 0)) return toast("Quantity must be a whole number (or leave it empty).", "err");
    setBusy(true);
    try {
      await api("/api/alerts", { method: "POST", body: { symbol: sym, direction: dir, targetPrice: p, side, quantity: q } });
      toast(`Alert set: ${sym} ${dir === "BELOW" ? "falls to" : "rises to"} ${formatInr(p)}. M91 will alert you.`, "ok");
      setPrice("");
      onCreated?.();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3">
        {!symbol && (
          <label className="text-xs text-muted">Stock
            <select value={sym} onChange={(e) => setSym(e.target.value)} className={inputCls}>{SYMBOLS.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
        )}
        <label className="text-xs text-muted">Alert me when price
          <select value={dir} onChange={(e) => setDir(e.target.value as "BELOW" | "ABOVE")} className={inputCls}>
            <option value="BELOW">falls to or below</option>
            <option value="ABOVE">rises to or above</option>
          </select>
        </label>
        <label className="text-xs text-muted">Target price (INR){currentPrice ? ` · now ${formatInr(currentPrice)}` : ""}
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="e.g. 450" className={inputCls} />
        </label>
        <label className="text-xs text-muted">I want to
          <select value={side} onChange={(e) => setSide(e.target.value as "BUY" | "SELL")} className={inputCls}><option value="BUY">Buy</option><option value="SELL">Sell</option></select>
        </label>
        <label className="text-xs text-muted">Quantity (optional: adds a one-tap trade button)
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ""))} placeholder="e.g. 10" className={inputCls} />
        </label>
      </div>
      <Button variant="primary" busy={busy} onClick={submit}><BellRing className="h-4 w-4" /> Set alert</Button>
      <p className="text-[11px] text-muted">The alert only notifies you through M91. Nothing trades unless you tap the Buy/Sell response (when a quantity is set).</p>
    </div>
  );
}
