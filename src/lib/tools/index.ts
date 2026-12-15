// Tool registry: ONE definition per tool, shared by the patient chat agent
// and the reception MCP server. The actor (who is calling) always comes from
// the session/token, never from the model's arguments.
import { z } from "zod";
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
