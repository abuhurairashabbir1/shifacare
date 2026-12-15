// Seed data from the challenge pack. Used by `npm run db:seed` and by the
// reception "Reset demo data" button. Keep it EXACTLY as the pack specifies.
import bcrypt from "bcryptjs";
import { inArray } from "drizzle-orm";
import { db, schema } from "./index";

const PASSWORD = "Demo123!";

export const SEED_DOCTORS = [
  { id: 1, name: "Dr. Nadia Rehman", speciality: "General Physician", aliases: ["nadia", "gp", "general physician", "general", "doctor"], workDays: [1, 2, 3, 4, 5], startTime: "10:00", endTime: "13:00" },
  { id: 2, name: "Dr. Kashif Mir", speciality: "Dentist", aliases: ["kashif", "dentist", "dental", "teeth", "daant"], workDays: [1, 3, 5], startTime: "15:00", endTime: "18:00" },
  { id: 3, name: "Dr. Amna Farooq", speciality: "Paediatrician (children)", aliases: ["amna", "paediatrician", "pediatrician", "child", "children", "bacha", "bachay"], workDays: [2, 4], startTime: "11:00", endTime: "14:00" },
];

export const SEED_USERS = [
  { email: "reception@shifacare.example", name: "Reception", role: "RECEPTION" as const, doctorId: null },
  { email: "bilal@shifacare.example", name: "Bilal Hassan", role: "PATIENT" as const, doctorId: null },
  { email: "usama@shifacare.example", name: "Usama Tariq", role: "PATIENT" as const, doctorId: null },
  { email: "rabia@shifacare.example", name: "Rabia Anwar", role: "PATIENT" as const, doctorId: null },
  { email: "hira@shifacare.example", name: "Hira Siddiqui", role: "PATIENT" as const, doctorId: null },
  { email: "nadia@shifacare.example", name: "Dr. Nadia Rehman", role: "DOCTOR" as const, doctorId: 1 },
  { email: "kashif@shifacare.example", name: "Dr. Kashif Mir", role: "DOCTOR" as const, doctorId: 2 },
  { email: "amna@shifacare.example", name: "Dr. Amna Farooq", role: "DOCTOR" as const, doctorId: 3 },
];

const SEED_APPOINTMENTS = [
  { email: "bilal@shifacare.example", doctorId: 1, date: "2026-12-17", time: "11:00", reason: null },
  { email: "usama@shifacare.example", doctorId: 2, date: "2026-12-16", time: "16:00", reason: null },
  { email: "rabia@shifacare.example", doctorId: 3, date: "2026-12-17", time: "11:00", reason: "For her child" },
];

/** Idempotent: creates/updates doctors and the 8 demo accounts. */
export async function ensureBaseData() {
  for (const d of SEED_DOCTORS) {
    await db.insert(schema.doctors).values(d).onConflictDoUpdate({ target: schema.doctors.id, set: d });
  }
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  for (const u of SEED_USERS) {
    await db
      .insert(schema.users)
      .values({ ...u, passwordHash })
      .onConflictDoUpdate({ target: schema.users.email, set: { ...u, passwordHash } });
  }
}

/** Deletes all appointments, chats, proposals and logs, then restores the 3 seed appointments. */
export async function resetDemoData() {
  await db.transaction(async (tx) => {
    await tx.delete(schema.auditLogs);
    await tx.delete(schema.changeLogs);
    await tx.delete(schema.chatMessages);
    await tx.delete(schema.proposals);
    await tx.delete(schema.appointments);

    const patients = await tx
      .select({ id: schema.users.id, email: schema.users.email })
      .from(schema.users)
      .where(inArray(schema.users.email, SEED_APPOINTMENTS.map((a) => a.email)));
    const idByEmail = new Map(patients.map((p) => [p.email, p.id]));

    await tx.insert(schema.appointments).values(
      SEED_APPOINTMENTS.map((a) => ({
        patientId: idByEmail.get(a.email)!,
        doctorId: a.doctorId,
        date: a.date,
        time: a.time,
        status: "BOOKED" as const,
        reason: a.reason,
      })),
    );
  });
}
