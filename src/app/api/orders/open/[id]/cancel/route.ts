import { route } from "@/lib/api";
import { cancelConditionalOrder } from "@/services/conditional";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>({ rate: 30 }, async (_req, { id }) => ({ order: cancelConditionalOrder(id) }));
