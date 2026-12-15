import { route } from "@/lib/api";
import { cancelPriceAlert } from "@/services/alerts";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>({ rate: 30 }, async (_req, { id }) => ({ alert: cancelPriceAlert(id) }));
