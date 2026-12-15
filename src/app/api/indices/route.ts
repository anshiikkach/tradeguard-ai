import { route } from "@/lib/api";
import { getIndices, marketHours } from "@/services/indices";

export const dynamic = "force-dynamic";

export const GET = route({ auth: "public" }, async () => ({ indices: getIndices(), hours: marketHours(), label: "Simulated indices built from this app's simulated stocks, not the real NSE/BSE indices" }));
