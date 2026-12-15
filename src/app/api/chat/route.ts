import { z } from "zod";
import { runAgent } from "@/lib/agent";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

export const maxDuration = 60;

const Body = z.object({ message: z.string().trim().min(1).max(500) });

// Streams NDJSON events: step → card/slots → message (see lib/agent.ts AgentEvent).
export const POST = handle(async (req: Request) => {
  const s = await requireRole("PATIENT");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please type a message (max 500 characters)." }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: unknown) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        for await (const event of runAgent({ userId: s.uid, role: "PATIENT", channel: "chat", name: s.name }, parsed.data.message)) {
          send(event);
        }
      } catch (e) {
        console.error(e);
        send({ type: "error", text: "Something went wrong. Your appointments are unchanged. Please try again." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
});
