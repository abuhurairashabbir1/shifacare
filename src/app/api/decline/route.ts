import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { audit, declineProposal } from "@/lib/booking";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

const Body = z.object({ proposalId: z.string().uuid() });

export const POST = handle(async (req: Request) => {
  const s = await requireRole("PATIENT");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });

  await declineProposal(s.uid, parsed.data.proposalId);
  await audit({ userId: s.uid, role: s.role, channel: "api" }, "decline", parsed.data, "OK");
  const text = "Okay, I haven't changed anything.";
  await db.insert(schema.chatMessages).values({ patientId: s.uid, role: "assistant", content: text, proposalId: parsed.data.proposalId });
  return NextResponse.json({ ok: true, message: text });
});
