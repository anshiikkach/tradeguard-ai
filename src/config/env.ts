/** Environment access. Read lazily so tests can change process.env. Never import into client code. */
export type M91Mode = "mock" | "real";

export function appEnv() {
  const e = process.env;
  const m91Mode: M91Mode = e.M91_MODE === "real" ? "real" : "mock";
  return {
    appUrl: e.APP_URL ?? "http://localhost:3000",
    dataDir: e.DATA_DIR?.trim() || "",
    databaseMode: (e.DATABASE_MODE ?? "auto") as "auto" | "sqlite" | "memory",
    geminiKey: e.GEMINI_API_KEY?.trim() || "",
    geminiModel: e.GEMINI_MODEL?.trim() || "gemini-flash-lite-latest",
    m91Mode,
    m91SendLink: e.M91_SEND_LINK?.trim() || "",
    m91CallbackSecret: e.M91_CALLBACK_SECRET?.trim() || "",
    m91AuthorizedResponders: (e.M91_AUTHORIZED_RESPONDER_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    demoMode: e.DEMO_MODE !== "false",
    ownerToken: e.OWNER_ACCESS_TOKEN?.trim() || "",
    isProd: e.NODE_ENV === "production",
  };
}

export const M91_DEFAULT_LABELS = { approve: "Approve", reject: "Reject", ack: "Acknowledge" } as const;
