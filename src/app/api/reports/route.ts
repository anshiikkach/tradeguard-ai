import { route } from "@/lib/api";
import { buildReport } from "@/services/reports";

export const dynamic = "force-dynamic";

export const GET = route({}, async () => buildReport());
