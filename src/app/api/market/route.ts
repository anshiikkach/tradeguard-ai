import { route } from "@/lib/api";
import { getMovers, getQuotes, marketStatus } from "@/services/market";
import { repo } from "@/services/database";

export const dynamic = "force-dynamic";

export const GET = route({ auth: "public" }, async () => {
  const quotes = getQuotes();
  return { quotes, ...getMovers(3), status: marketStatus(), watchlist: repo.settings().watchlist, label: "Simulated prices, not live exchange data" };
});
