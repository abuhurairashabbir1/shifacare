import { NextResponse } from "next/server";
import { ensureBaseData, resetDemoData } from "@/db/seed";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

// Reception "Reset demo data": wipes appointments, chats, proposals and logs,
// then restores exactly the 3 seed appointments.
export const POST = handle(async () => {
  await requireRole("RECEPTION");
  await ensureBaseData();
  await resetDemoData();
  return NextResponse.json({ ok: true });
});
