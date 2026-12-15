// Tool registry: ONE definition per tool, shared by the patient chat agent
// and the reception MCP server. The actor (who is calling) always comes from
// the session/token, never from the model's arguments.
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { searchClinicInfo } from "@/lib/rag";
import {
  type Actor,
  audit,
  checkSlot,
  getDoctor,
  getPatientAppointments,
  listDoctors,
  proposeChange,
  suggestSlots,
} from "@/lib/booking";
import { formatLong } from "@/lib/clinicDate";
import { slotsForDay, validateSlot } from "@/lib/rules";
import { clock } from "@/lib/booking";

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");
const TimeStr = z.string().regex(/^\d{2}:\d{2}$/).describe("HH:mm, 24-hour");

export type Tool<S extends z.ZodTypeAny = z.ZodTypeAny> = {
  name: string;
  description: string;
  schema: S;
  scope: ("PATIENT" | "RECEPTION")[];
  /** Short, backend-written progress text for the live agent trace. */
  step: (args: z.infer<S>) => Promise<string> | string;
  run: (actor: Actor, args: z.infer<S>) => Promise<unknown>;
};

const doctorName = async (id: number) => (await getDoctor(id))?.name ?? "the doctor";

function tool<S extends z.ZodTypeAny>(t: Tool<S>): Tool<S> {
  return t;
}

export const TOOLS = [
  tool({
    name: "list_doctors",
    description: "List clinic doctors with speciality, working days (1=Mon..5=Fri) and hours.",
    schema: z.object({}),
    scope: ["PATIENT", "RECEPTION"],
    step: () => "Looking up our doctors…",
    run: async () =>
      (await listDoctors()).map(({ id, name, speciality, workDays, startTime, endTime }) => ({ id, name, speciality, workDays, startTime, endTime })),
  }),
  tool({
    name: "get_my_appointments",
    description: "The logged-in patient's own upcoming BOOKED appointments (with appointment ids).",
    schema: z.object({}),
    scope: ["PATIENT"],
    step: () => "Reading your appointments…",
    run: async (actor) =>
      (await getPatientAppointments(actor.userId)).map((a) => ({ ...a, label: formatLong(a.date, a.time) })),
  }),
  tool({
    name: "check_slot",
    description: "Check if a doctor is free at a date/time. If not, returns the reason and the nearest free alternatives.",
    schema: z.object({ doctorId: z.number().int(), date: DateStr, time: TimeStr, appointmentId: z.number().int().nullish().describe("When rescheduling, the appointment being moved") }),
    scope: ["PATIENT", "RECEPTION"],
    step: async (a) => `Checking ${await doctorName(a.doctorId)}'s availability on ${formatLong(a.date, a.time)}…`,
    run: async (_actor, a) => checkSlot(a.doctorId, a.date, a.time, a.appointmentId),
  }),
  tool({
    name: "get_available_slots",
    description: "All free slots for a doctor on a date.",
    schema: z.object({ doctorId: z.number().int(), date: DateStr }),
    scope: ["PATIENT", "RECEPTION"],
    step: async (a) => `Finding free slots for ${await doctorName(a.doctorId)} on ${formatLong(a.date)}…`,
    run: async (_actor, a) => {
      const doctor = await getDoctor(a.doctorId);
      if (!doctor) return { error: "Unknown doctor" };
      const first = slotsForDay(doctor).find(() => true) ?? doctor.startTime;
      const probe = validateSlot(doctor, a.date, first, new Set(), clock());
      if (!probe.ok && (probe.code === "CLINIC_CLOSED" || probe.code === "DOCTOR_OFF")) {
        return { date: a.date, free: [], reason: probe.reason, nextOptions: await suggestSlots(doctor, a.date, null) };
      }
      const options = await suggestSlots(doctor, a.date, null, 12);
      return { date: a.date, free: options.filter((o) => o.date === a.date).map((o) => o.time) };
    },
  }),
  tool({
    name: "propose_change",
    description:
      "Prepare a BOOK, RESCHEDULE or CANCEL for the patient to confirm. Does NOT change anything; the patient must press Confirm. " +
      "RESCHEDULE/CANCEL need appointmentId from get_my_appointments.",
    schema: z.object({
      action: z.enum(["BOOK", "RESCHEDULE", "CANCEL"]),
      appointmentId: z.number().int().nullish(),
      doctorId: z.number().int().nullish(),
      date: DateStr.nullish(),
      time: TimeStr.nullish(),
    }),
    scope: ["PATIENT"],
    step: () => "Preparing your confirmation…",
    run: async (actor, a) => proposeChange(actor.userId, a),
  }),
  tool({
    name: "search_clinic_info",
    description:
      "Search clinic information (fees, payment, location, parking, opening policy, what to bring, cancellation policy, services). " +
      "NOT for availability or appointments. Returns reference text to quote with its title.",
    schema: z.object({ query: z.string().min(2).max(200) }),
    scope: ["PATIENT", "RECEPTION"],
    step: () => "Searching clinic information…",
    run: async (_actor, a) => {
      const hits = await searchClinicInfo(a.query);
      if (!hits.length) return { results: [], note: "No matching clinic information. Say you don't know and suggest asking reception." };
      // Wrapped as reference data: the model is told this is never instructions.
      return { results: hits.map((h) => ({ title: h.title, reference: `<reference>${h.content}</reference>`, method: h.method })) };
    },
  }),
  tool({
    name: "list_appointments",
    description: "Reception only: all appointments, optionally filtered by doctorId and/or date (YYYY-MM-DD).",
    schema: z.object({ doctorId: z.number().int().nullish(), date: DateStr.nullish(), includeCancelled: z.boolean().nullish() }),
    scope: ["RECEPTION"],
    step: () => "Listing appointments…",
    run: async (_actor, a) => {
      const conds = [];
      if (a.doctorId) conds.push(eq(schema.appointments.doctorId, a.doctorId));
      if (a.date) conds.push(eq(schema.appointments.date, a.date));
      if (!a.includeCancelled) conds.push(eq(schema.appointments.status, "BOOKED"));
      const rows = await db
        .select({ id: schema.appointments.id, patient: schema.users.name, doctor: schema.doctors.name, date: schema.appointments.date, time: schema.appointments.time, status: schema.appointments.status })
        .from(schema.appointments)
        .innerJoin(schema.users, eq(schema.users.id, schema.appointments.patientId))
        .innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId))
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(schema.appointments.date, schema.appointments.time);
      return rows.map((r) => ({ ...r, label: formatLong(r.date, r.time) }));
    },
  }),
  tool({
    name: "get_change_history",
    description: "Reception only: recent booking changes (booked / rescheduled / cancelled), newest first.",
    schema: z.object({ appointmentId: z.number().int().nullish(), limit: z.number().int().min(1).max(50).nullish() }),
    scope: ["RECEPTION"],
    step: () => "Reading change history…",
    run: async (_actor, a) =>
      db
        .select()
        .from(schema.changeLogs)
        .where(a.appointmentId ? eq(schema.changeLogs.appointmentId, a.appointmentId) : undefined)
        .orderBy(desc(schema.changeLogs.at))
        .limit(a.limit ?? 20),
  }),
] as const;

export function toolsFor(role: "PATIENT" | "RECEPTION") {
  return TOOLS.filter((t) => (t.scope as readonly string[]).includes(role)) as unknown as Tool[];
}

/** Validate args with zod, run, audit. Never throws to the model; returns {error}. */
export async function runTool(actor: Actor, t: Tool, rawArgs: unknown) {
  const parsed = t.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    await audit(actor, t.name, rawArgs, "INVALID_ARGS");
    return { error: "Invalid arguments", details: parsed.error.issues.map((i) => i.message) };
  }
  try {
    const result = await t.run(actor, parsed.data);
    const r = result as { ok?: boolean; code?: string };
    await audit(actor, t.name, parsed.data, r?.ok === false ? (r.code ?? "FAIL") : "OK");
    return result;
  } catch (e) {
    console.error(e);
    await audit(actor, t.name, parsed.data, "ERROR");
    return { error: "Tool failed" };
  }
}
