import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupFreshStore } from "./helpers";

describe("quota-aware AI routing", () => {
  beforeEach(async () => {
    vi.resetModules();
    process.env.GEMINI_API_KEY = "test-key";
    await setupFreshStore();
  });
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
    vi.unstubAllGlobals();
  });

  it("answers routine questions without calling Gemini", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const { askAssistant } = await import("@/services/ai");
    for (const q of ["Analyse RELIANCE stock.", "Analyse my portfolio.", "Which stocks are performing well?", "Explain the risks of TCS."]) {
      const r = await askAssistant(q);
      expect(r.via).toBe("rules");
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("uses Gemini for open-ended questions, caches, and stops calling after a 429", async () => {
    const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: "Because." }) }] } }] }), { status: 200 });
    const f = vi.fn().mockImplementation(async () => ok());
    vi.stubGlobal("fetch", f);
    const { askAssistant } = await import("@/services/ai");
    const a = await askAssistant("Why diversify my money?");
    expect(a.via).toBe("gemini");
    const b = await askAssistant("Why diversify my money?");
    expect(b.via).toBe("cache");
    expect(f).toHaveBeenCalledTimes(1);

    f.mockImplementation(async () => new Response("quota", { status: 429 }));
    const c = await askAssistant("How should I think about sector risk?");
    expect(c.via).toBe("rules");
    expect(c.notice).toMatch(/quota/i);
    const calls = f.mock.calls.length;
    const d = await askAssistant("Compare banks versus IT stocks");
    expect(d.notice).toMatch(/quota/i);
    expect(f.mock.calls.length).toBe(calls); // cooldown: no further calls
  });
});
