import { route } from "@/lib/api";
import { cancelOrder } from "@/services/trading";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>({ rate: 30 }, async (_req, { id }) => ({ order: await cancelOrder(id) }));
