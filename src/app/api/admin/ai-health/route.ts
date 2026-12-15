import { NextResponse } from "next/server";
import { health } from "@/lib/ai/pool";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

// Usable keys per provider (never exposes the keys themselves).
export const GET = handle(async () => {
  await requireRole("RECEPTION");
  return NextResponse.json({ providers: await health() });
});
