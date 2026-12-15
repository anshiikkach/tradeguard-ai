import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { repo } from "@/services/database";
import { placeOrder, syncApprovals } from "@/services/trading";
import { qtyFor, setupFreshStore } from "./helpers";

setupFreshStore();
const LINK = "https://m91.test/s/SECRET-TOKEN";

beforeEach(() => {
  process.env.M91_MODE = "real";
  process.env.M91_SEND_LINK = LINK;
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env.M91_MODE = "mock";
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("real M91 provider (fetch mocked; no real requests)", () => {
  it("keeps the trade pending and flags delivery FAILED when M91 is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.order.status).toBe("PENDING_APPROVAL");
    expect(r.approval?.deliveryStatus).toBe("FAILED");
    expect(r.approval?.deliveryError).not.toContain("SECRET-TOKEN");
    expect(repo.holding("TCS")).toBeUndefined();
  });

  it("treats delivered=0 as a failure and never falls back to mock", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ success: true, data: { _id: "a1", delivered: 0 } }, 201)));
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.approval?.deliveryStatus).toBe("FAILED");
    expect(r.approval?.mode).toBe("real");
  });

  it("executes only when the read-back decision label is Approve", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ success: true, data: { _id: "alert1", delivered: 2 } }, 201));
    vi.stubGlobal("fetch", fetchMock);
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.approval?.deliveryStatus).toBe("SENT");
    expect(r.approval?.m91Ref).toBe("alert1");
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.customId).toBe(r.approval!.customId);
    expect(sent.responseOptions.map((o: { label: string }) => o.label)).toEqual(["Approve", "Approve half", "Reject"]);

    // pending: decision null -> nothing happens
    fetchMock.mockResolvedValue(json({ success: true, data: { decision: null, status: "OPEN" } }));
    await syncApprovals(true);
    expect(repo.order(r.order.id)?.status).toBe("PENDING_APPROVAL");

    // a rejection is a decision too: must not execute
    fetchMock.mockResolvedValue(json({ success: true, data: { decision: { label: "Reject", by: "u1" }, status: "OPEN" } }));
    await syncApprovals(true);
    expect(repo.order(r.order.id)?.status).toBe("REJECTED");
    expect(repo.holding("TCS")).toBeUndefined();
  });

  it("approves on label Approve", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ success: true, data: { _id: "alert2", delivered: 1 } }, 201));
    vi.stubGlobal("fetch", fetchMock);
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    fetchMock.mockResolvedValue(json({ success: true, data: { decision: { label: "Approve", by: { id: "u1" } }, status: "OPEN" } }));
    await syncApprovals(true);
    expect(repo.order(r.order.id)?.status).toBe("EXECUTED");
  });

  it("fails safely when real mode has no send link configured", async () => {
    delete process.env.M91_SEND_LINK;
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.approval?.deliveryStatus).toBe("FAILED");
    expect(r.order.status).toBe("PENDING_APPROVAL");
  });
});
