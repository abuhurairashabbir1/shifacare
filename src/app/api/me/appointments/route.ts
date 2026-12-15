import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { formatLong } from "@/lib/clinicDate";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/session";

// The logged-in patient's own BOOKED appointments. Scoped by session uid only.
export const GET = handle(async () => {
  const s = await requireRole("PATIENT");
  const rows = await db
    .select({
      id: schema.appointments.id,
      date: schema.appointments.date,
      time: schema.appointments.time,
      doctor: schema.doctors.name,
      speciality: schema.doctors.speciality,
    })
    .from(schema.appointments)
    .innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId))
    .where(and(eq(schema.appointments.patientId, s.uid), eq(schema.appointments.status, "BOOKED")))
    .orderBy(asc(schema.appointments.date), asc(schema.appointments.time));
  return NextResponse.json({ appointments: rows.map((r) => ({ ...r, label: formatLong(r.date, r.time) })) });
});
