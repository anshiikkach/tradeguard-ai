import { z } from "zod";
import { route } from "@/lib/api";
import { askAssistant, geminiStatus } from "@/services/ai";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    message: z.string().trim().min(1).max(1000),
    history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) })).max(12).optional(),
  })
  .strict();

export const GET = route({}, async () => geminiStatus());

export const POST = route({ rate: 12 }, async (req) => {
  const { message, history } = Body.parse(await req.json());
  return askAssistant(message, history);
});
