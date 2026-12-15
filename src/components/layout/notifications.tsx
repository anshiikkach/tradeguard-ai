"use client";
import Link from "next/link";
import { useState } from "react";
import { Bell } from "lucide-react";
import { fmtTime, useApi } from "@/lib/client";
import type { ActivityLog } from "@/types";

const KEY = "tg_notif_seen";

/** Topbar notification centre: recent activity (orders, alerts, risk events) with an unread count. */
export function NotificationBell() {
  const { data } = useApi<{ items: ActivityLog[]; pendingApprovals: number }>("/api/notifications", { interval: 30000 });
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => (typeof window === "undefined" ? "" : (window.localStorage.getItem(KEY) ?? "")));
  const items = data?.items ?? [];
  const unread = items.filter((i) => i.at > seen).length;

  function toggle() {
    const next = !open;
    setOpen(next);
    if (!next && items[0]) {
      window.localStorage.setItem(KEY, items[0].at);
      setSeen(items[0].at);
    }
  }
  return (
    <div className="relative">
      <button onClick={toggle} aria-label="Notifications" className="relative rounded-md p-1.5 text-muted hover:text-fg">
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-accent px-1 text-[10px] font-semibold text-bg">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[85vw] rounded-xl border border-line bg-panel p-2 shadow-xl" role="dialog" aria-label="Notifications">
          <div className="flex items-center justify-between px-2 py-1 text-xs text-muted uppercase"><span>Recent activity</span>{data && data.pendingApprovals > 0 && <Link href="/approvals" onClick={toggle} className="text-warn normal-case">{data.pendingApprovals} awaiting approval</Link>}</div>
          {items.length === 0 ? <p className="px-2 py-4 text-sm text-muted">Nothing yet.</p> : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto text-sm">
              {items.map((i) => <li key={i.id} className="px-2 py-2"><p>{i.description}</p><p className="text-[11px] text-muted">{fmtTime(i.at)} · {i.eventType.replace(/_/g, " ").toLowerCase()}</p></li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
