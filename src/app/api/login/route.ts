import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { handle } from "@/lib/http";
import { createSession } from "@/lib/session";

const Body = z.object({ email: z.string().trim().toLowerCase(), password: z.string() });

export const POST = handle(async (req: Request) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });

  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, parsed.data.email));
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return NextResponse.json({ error: "Wrong email or password." }, { status: 401 });
  }
  await createSession({ uid: user.id, role: user.role, name: user.name, doctorId: user.doctorId });
  return NextResponse.json({ role: user.role, name: user.name });
});
