import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { repo } from "@/services/database";

export const dynamic = "force-dynamic";

/** Spreadsheet-safe CSV cell: quotes, and a leading apostrophe blocks formula injection. */
const cell = (v: unknown) => {
  let s = v === undefined || v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};
const inr = (p?: number) => (p === undefined ? "" : (p / 100).toFixed(2));

export const GET = route({ rate: 20 }, async (req) => {
  const kind = new URL(req.url).searchParams.get("type") === "funds" ? "funds" : "trades";
  const rows: unknown[][] =
    kind === "funds"
      ? [["Date", "Type", "Amount (INR)", "Balance after (INR)"], ...repo.fundTxs().map((f) => [f.at, f.type, inr(f.amount), inr(f.balanceAfter)])]
      : [
          ["Created", "Symbol", "Side", "Quantity", "Status", "Source", "Price (INR)", "Value (INR)", "Charges (INR)", "Realized P&L (INR)", "Order id"],
          ...repo.orders().map((o) => [o.createdAt, o.symbol, o.type, o.quantity, o.status, o.source, inr(o.executionPrice ?? o.requestedPrice), inr(o.totalValue), inr(o.charges), inr(o.realizedPnl), o.id]),
        ];
  const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tradeguard-${kind}.csv"`, "Cache-Control": "no-store" } });
});
