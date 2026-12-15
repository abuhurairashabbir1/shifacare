import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

export const GET = handle(async () => {
  const s = await requireRole("PATIENT");
  const rows = await db
    .select({ id: schema.chatMessages.id, role: schema.chatMessages.role, content: schema.chatMessages.content, at: schema.chatMessages.createdAt })
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.patientId, s.uid))
    .orderBy(asc(schema.chatMessages.id));
  return NextResponse.json({ messages: rows.filter((r) => r.role !== "tool") });
});
