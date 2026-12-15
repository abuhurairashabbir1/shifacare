import { and, desc, eq, gt, inArray, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { formatLong } from "@/lib/clinicDate";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

// Reception view: all appointments + change history.
// ?doctor=<id>&date=YYYY-MM-DD filter; ?since=<ISO> returns ids changed since then (row highlight).
export const GET = handle(async (req: Request) => {
  await requireRole("RECEPTION");
  const url = new URL(req.url);
  const doctor = url.searchParams.get("doctor");
  const date = url.searchParams.get("date");
  const since = url.searchParams.get("since");

  const conds: SQL[] = [];
  if (doctor) conds.push(eq(schema.appointments.doctorId, Number(doctor)));
  if (date) conds.push(eq(schema.appointments.date, date));

  const rows = await db
    .select({
      id: schema.appointments.id,
      patient: schema.users.name,
      doctor: schema.doctors.name,
      doctorId: schema.doctors.id,
      date: schema.appointments.date,
      time: schema.appointments.time,
      status: schema.appointments.status,
      reason: schema.appointments.reason,
      updatedAt: schema.appointments.updatedAt,
    })
    .from(schema.appointments)
    .innerJoin(schema.users, eq(schema.users.id, schema.appointments.patientId))
    .innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(schema.appointments.date, schema.appointments.time);

  const ids = rows.map((r) => r.id);
  const history = ids.length
    ? await db
        .select()
        .from(schema.changeLogs)
        .where(inArray(schema.changeLogs.appointmentId, ids))
        .orderBy(desc(schema.changeLogs.at))
    : [];

  const describe = (h: (typeof history)[number]) => {
    if (h.action === "RESCHEDULED") return `Rescheduled from ${formatLong(h.oldDate!, h.oldTime!)} to ${formatLong(h.newDate!, h.newTime!)} by ${h.by}`;
    if (h.action === "CANCELLED") return `Cancelled (was ${formatLong(h.oldDate!, h.oldTime!)}) by ${h.by}`;
    return `Booked for ${formatLong(h.newDate!, h.newTime!)} by ${h.by}`;
  };

  let changedIds: number[] = [];
  if (since) {
    const sinceDate = new Date(since);
    if (!Number.isNaN(sinceDate.getTime())) {
      const changed = await db
        .select({ id: schema.appointments.id })
        .from(schema.appointments)
        .where(gt(schema.appointments.updatedAt, sinceDate));
      const logged = history.filter((h) => h.at > sinceDate).map((h) => h.appointmentId);
      changedIds = [...new Set([...changed.map((c) => c.id), ...logged])];
    }
  }

  return NextResponse.json({
    serverTime: new Date().toISOString(),
    changedIds,
    appointments: rows.map((r) => ({
      ...r,
      label: formatLong(r.date, r.time),
      history: history.filter((h) => h.appointmentId === r.id).map((h) => ({ at: h.at, text: describe(h) })),
    })),
  });
});
