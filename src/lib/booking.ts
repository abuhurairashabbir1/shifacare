// Booking service: the ONLY place that reads/writes appointments.
// Used by the chat tools, the confirm route and MCP, so every channel gets
// the same validation, ownership checks and audit.
import { and, between, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, clinicNowTime, clinicToday, formatLong } from "./clinicDate";
import { PROPOSAL_TTL_MS, signProposal, verifyProposal, type ProposalFields } from "./proposal";
import { nearestFreeSlots, validateSlot, type Clock, type DoctorSchedule, type SlotCode } from "./rules";

export const clock = (): Clock => ({ today: clinicToday(), nowTime: clinicNowTime() });

export type Actor = { userId: number; role: "PATIENT" | "RECEPTION" | "DOCTOR"; channel: "chat" | "mcp" | "api" };

export async function audit(actor: Actor, tool: string, args: unknown, resultCode: string) {
  await db.insert(schema.auditLogs).values({
    actor: `${actor.role.toLowerCase()}:${actor.userId}`,
    channel: actor.channel,
    tool,
    args: args as object,
    resultCode,
  });
}

export async function listDoctors(): Promise<(DoctorSchedule & { speciality: string; aliases: string[] })[]> {
  return db.select().from(schema.doctors).orderBy(schema.doctors.id);
}

export async function getDoctor(id: number) {
  const [d] = await db.select().from(schema.doctors).where(eq(schema.doctors.id, id));
  return d ?? null;
}

/** BOOKED times for a doctor on a date, optionally ignoring one appointment (the one being moved). */
async function takenTimes(doctorId: number, date: string, ignoreAppointmentId?: number | null) {
  const conds = [
    eq(schema.appointments.doctorId, doctorId),
    eq(schema.appointments.date, date),
    eq(schema.appointments.status, "BOOKED"),
  ];
  if (ignoreAppointmentId) conds.push(ne(schema.appointments.id, ignoreAppointmentId));
  const rows = await db.select({ time: schema.appointments.time }).from(schema.appointments).where(and(...conds));
  return new Set(rows.map((r) => r.time));
}

export async function suggestSlots(doctor: DoctorSchedule, date: string, time: string | null, n = 3) {
  const from = date < clinicToday() ? clinicToday() : date;
  const booked = await db
    .select({ date: schema.appointments.date, time: schema.appointments.time })
    .from(schema.appointments)
    .where(
      and(
        eq(schema.appointments.doctorId, doctor.id),
        eq(schema.appointments.status, "BOOKED"),
        between(schema.appointments.date, from, addDays(from, 14)),
      ),
    );
  return nearestFreeSlots(doctor, date, time, booked, clock(), n).map((s) => ({
    ...s,
    doctorId: doctor.id,
    label: formatLong(s.date, s.time),
  }));
}

export type CheckResult =
  | { ok: true; doctor: string; label: string }
  | { ok: false; code: SlotCode | "UNKNOWN_DOCTOR"; reason: string; alternatives: Awaited<ReturnType<typeof suggestSlots>> };

export async function checkSlot(doctorId: number, date: string, time: string, ignoreAppointmentId?: number | null): Promise<CheckResult> {
  const doctor = await getDoctor(doctorId);
  if (!doctor) return { ok: false, code: "UNKNOWN_DOCTOR", reason: "I couldn't find that doctor.", alternatives: [] };
  const res = validateSlot(doctor, date, time, await takenTimes(doctorId, date, ignoreAppointmentId), clock());
  if (res.ok) return { ok: true, doctor: doctor.name, label: formatLong(date, time) };
  return { ok: false, code: res.code, reason: res.reason, alternatives: await suggestSlots(doctor, date, time) };
}

export async function getPatientAppointments(patientId: number) {
  return db
    .select({
      id: schema.appointments.id,
      doctorId: schema.appointments.doctorId,
      doctor: schema.doctors.name,
      date: schema.appointments.date,
      time: schema.appointments.time,
    })
    .from(schema.appointments)
    .innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId))
    .where(and(eq(schema.appointments.patientId, patientId), eq(schema.appointments.status, "BOOKED")))
    .orderBy(schema.appointments.date, schema.appointments.time);
}

export type ProposalCard = {
  id: string;
  token: string;
  action: "BOOK" | "RESCHEDULE" | "CANCEL";
  doctor: string;
  old: string | null; // full date label of the current appointment
  new: string | null; // full date label of the new slot
  expiresAt: string;
};

type ProposeInput = {
  action: "BOOK" | "RESCHEDULE" | "CANCEL";
  appointmentId?: number | null;
  doctorId?: number | null;
  date?: string | null;
  time?: string | null;
};

/**
 * Validates and stores a PENDING proposal, returning a signed card for the UI.
 * Changes NO appointment data.
 */
export async function proposeChange(
  patientId: number,
  input: ProposeInput,
): Promise<{ ok: true; card: ProposalCard } | { ok: false; code: string; reason: string; alternatives?: Awaited<ReturnType<typeof suggestSlots>> }> {
  let existing: { id: number; doctorId: number; date: string; time: string } | null = null;

  if (input.action !== "BOOK") {
    if (!input.appointmentId) return { ok: false, code: "NEED_APPOINTMENT", reason: "Which appointment do you mean?" };
    const [a] = await db
      .select()
      .from(schema.appointments)
      .where(and(eq(schema.appointments.id, input.appointmentId), eq(schema.appointments.patientId, patientId), eq(schema.appointments.status, "BOOKED")));
    if (!a) return { ok: false, code: "NOT_YOURS", reason: "I couldn't find that appointment in your bookings." };
    existing = a;
  }

  const doctorId = input.action === "BOOK" ? input.doctorId : (input.doctorId ?? existing!.doctorId);
  const date = input.action === "CANCEL" ? existing!.date : input.date;
  const time = input.action === "CANCEL" ? existing!.time : input.time;
  if (!doctorId || !date || !time) return { ok: false, code: "INCOMPLETE", reason: "I need the doctor, date and time." };

  if (input.action !== "CANCEL") {
    const check = await checkSlot(doctorId, date, time, existing?.id);
    if (!check.ok) return check;
  }

  const doctor = (await getDoctor(doctorId))!;
  // Only one open proposal per patient at a time.
  await db
    .update(schema.proposals)
    .set({ status: "EXPIRED" })
    .where(and(eq(schema.proposals.patientId, patientId), eq(schema.proposals.status, "PENDING")));

  const expiresAt = new Date(Date.now() + PROPOSAL_TTL_MS);
  const [p] = await db
    .insert(schema.proposals)
    .values({ patientId, action: input.action, appointmentId: existing?.id ?? null, doctorId, date, time, expiresAt })
    .returning();

  const fields: ProposalFields = { ...p, expiresAt: p.expiresAt };
  return {
    ok: true,
    card: {
      id: p.id,
      token: signProposal(fields),
      action: p.action,
      doctor: doctor.name,
      old: existing ? formatLong(existing.date, existing.time) : null,
      new: input.action === "CANCEL" ? null : formatLong(date, time),
      expiresAt: p.expiresAt.toISOString(),
    },
  };
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

export type ConfirmResult =
  | { ok: true; message: string }
  | { ok: false; code: string; reason: string; alternatives?: Awaited<ReturnType<typeof suggestSlots>> };

/** Execute a signed proposal. Re-validates everything inside a transaction. */
export async function confirmProposal(patientId: number, proposalId: string, token: string): Promise<ConfirmResult> {
  const [p] = await db.select().from(schema.proposals).where(eq(schema.proposals.id, proposalId));
  if (!p || p.patientId !== patientId) return { ok: false, code: "NOT_FOUND", reason: "That request was not found." };
  if (!verifyProposal({ ...p }, token)) return { ok: false, code: "BAD_TOKEN", reason: "This confirmation is not valid." };
  if (p.status !== "PENDING") return { ok: false, code: "USED", reason: "This request was already handled." };
  if (p.expiresAt.getTime() < Date.now()) {
    await db.update(schema.proposals).set({ status: "EXPIRED" }).where(eq(schema.proposals.id, p.id));
    return { ok: false, code: "EXPIRED", reason: "This request expired. Please ask again." };
  }

  const doctor = (await getDoctor(p.doctorId))!;
  try {
    const message = await db.transaction(async (tx) => {
      // Single-use: claim the proposal first; a second concurrent confirm updates 0 rows.
      const claimed = await tx
        .update(schema.proposals)
        .set({ status: "CONFIRMED" })
        .where(and(eq(schema.proposals.id, p.id), eq(schema.proposals.status, "PENDING")))
        .returning({ id: schema.proposals.id });
      if (claimed.length === 0) throw new ConfirmError("USED", "This request was already handled.");

      let old: { date: string; time: string } | null = null;
      if (p.appointmentId) {
        const [a] = await tx
          .select()
          .from(schema.appointments)
          .where(and(eq(schema.appointments.id, p.appointmentId), eq(schema.appointments.patientId, patientId), eq(schema.appointments.status, "BOOKED")));
        if (!a) throw new ConfirmError("NOT_YOURS", "That appointment no longer exists.");
        old = { date: a.date, time: a.time };
      }

      if (p.action !== "CANCEL") {
        const taken = await tx
          .select({ time: schema.appointments.time })
          .from(schema.appointments)
          .where(and(eq(schema.appointments.doctorId, p.doctorId), eq(schema.appointments.date, p.date), eq(schema.appointments.status, "BOOKED"), ...(p.appointmentId ? [ne(schema.appointments.id, p.appointmentId)] : [])));
        const v = validateSlot(doctor, p.date, p.time, new Set(taken.map((t) => t.time)), clock());
        if (!v.ok) throw new ConfirmError(v.code, v.reason);
      }

      let appointmentId = p.appointmentId;
      if (p.action === "BOOK") {
        const [a] = await tx
          .insert(schema.appointments)
          .values({ doctorId: p.doctorId, patientId, date: p.date, time: p.time })
          .returning({ id: schema.appointments.id });
        appointmentId = a.id;
      } else if (p.action === "RESCHEDULE") {
        await tx
          .update(schema.appointments)
          .set({ date: p.date, time: p.time, updatedAt: new Date() })
          .where(eq(schema.appointments.id, p.appointmentId!));
      } else {
        await tx
          .update(schema.appointments)
          .set({ status: "CANCELLED", updatedAt: new Date() })
          .where(eq(schema.appointments.id, p.appointmentId!));
      }

      await tx.insert(schema.changeLogs).values({
        appointmentId: appointmentId!,
        action: p.action === "BOOK" ? "BOOKED" : p.action === "RESCHEDULE" ? "RESCHEDULED" : "CANCELLED",
        oldDate: old?.date ?? null,
        oldTime: old?.time ?? null,
        newDate: p.action === "CANCEL" ? null : p.date,
        newTime: p.action === "CANCEL" ? null : p.time,
        by: "patient",
      });

      if (p.action === "BOOK") return `Booked: ${doctor.name} on ${formatLong(p.date, p.time)}.`;
      if (p.action === "RESCHEDULE") return `Moved your appointment with ${doctor.name} from ${formatLong(old!.date, old!.time)} to ${formatLong(p.date, p.time)}.`;
      return `Cancelled your appointment with ${doctor.name} on ${formatLong(old!.date, old!.time)}.`;
    });
    return { ok: true, message };
  } catch (e) {
    if (e instanceof ConfirmError) {
      const alternatives = e.code === "TAKEN" ? await suggestSlots(doctor, p.date, p.time) : undefined;
      return { ok: false, code: e.code, reason: e.reason, alternatives };
    }
    if (isUniqueViolation(e)) {
      return { ok: false, code: "TAKEN", reason: `Sorry, ${formatLong(p.date, p.time)} was just booked by someone else.`, alternatives: await suggestSlots(doctor, p.date, p.time) };
    }
    throw e;
  }
}

class ConfirmError extends Error {
  constructor(public code: string, public reason: string) {
    super(reason);
  }
}

export async function declineProposal(patientId: number, proposalId: string) {
  await db
    .update(schema.proposals)
    .set({ status: "DECLINED" })
    .where(and(eq(schema.proposals.id, proposalId), eq(schema.proposals.patientId, patientId), eq(schema.proposals.status, "PENDING")));
}
