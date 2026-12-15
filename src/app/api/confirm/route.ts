import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { audit, confirmProposal } from "@/lib/booking";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

const Body = z.object({ proposalId: z.string().uuid(), token: z.string().regex(/^[0-9a-f]{64}$/) });

// The ONLY route that changes appointments, and only for a signed, pending,
// unexpired proposal owned by the logged-in patient.
export const POST = handle(async (req: Request) => {
  const s = await requireRole("PATIENT");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, reason: "This confirmation is not valid." }, { status: 400 });

  const result = await confirmProposal(s.uid, parsed.data.proposalId, parsed.data.token);
  await audit({ userId: s.uid, role: s.role, channel: "api" }, "confirm", { proposalId: parsed.data.proposalId }, result.ok ? "OK" : result.code);

  const text = result.ok ? result.message : result.reason;
  await db.insert(schema.chatMessages).values({ patientId: s.uid, role: "assistant", content: text, proposalId: parsed.data.proposalId });
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
});
