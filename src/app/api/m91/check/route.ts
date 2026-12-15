import { route } from "@/lib/api";
import { checkM91Connection } from "@/services/m91";

export const dynamic = "force-dynamic";

/** Verifies the send link. Raises no alert (documented: a bare GET on the link is the connection test). */
export const POST = route({ rate: 10 }, async () => checkM91Connection());
