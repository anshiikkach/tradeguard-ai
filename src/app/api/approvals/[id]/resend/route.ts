import { route } from "@/lib/api";
import { resendApproval } from "@/services/trading";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>({ rate: 20 }, async (_req, { id }) => ({ approval: await resendApproval(id) }));
