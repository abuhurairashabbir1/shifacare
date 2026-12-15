// Booking rules. Pure functions with no DB and no AI, so they're easy to test
// and explain. The database's partial unique index is the final guard
// against double booking; these rules give friendly reasons and alternatives.

import { addDays, dayOfWeek, formatLong } from "./clinicDate";

export const SLOT_MINUTES = 30;

export type DoctorSchedule = {
  id: number;
  name: string;
  workDays: number[]; // 1 = Monday ... 5 = Friday (same numbering as dayOfWeek)
  startTime: string; // "10:00"
  endTime: string; // "13:00" (closing time; last slot starts 30 min before)
};

export type SlotCode =
  | "CLINIC_CLOSED"
  | "DOCTOR_OFF"
  | "OUTSIDE_HOURS"
  | "NOT_ON_GRID"
  | "IN_PAST"
  | "TAKEN";

export type SlotResult = { ok: true } | { ok: false; code: SlotCode; reason: string };

export type Clock = { today: string; nowTime: string };

export const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export const fromMinutes = (n: number) =>
  `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** All slot start times for a doctor on a working day, e.g. 10:00 ... 12:30. */
export function slotsForDay(doc: DoctorSchedule): string[] {
  const out: string[] = [];
  for (let t = toMinutes(doc.startTime); t + SLOT_MINUTES <= toMinutes(doc.endTime); t += SLOT_MINUTES) {
    out.push(fromMinutes(t));
  }
  return out;
}

function isPast(date: string, time: string, clock: Clock): boolean {
  if (date < clock.today) return true;
  return date === clock.today && toMinutes(time) <= toMinutes(clock.nowTime);
}

/** Validate a slot. `takenTimes` = times already BOOKED for this doctor on `date`. */
export function validateSlot(
  doc: DoctorSchedule,
  date: string,
  time: string,
  takenTimes: Set<string>,
  clock: Clock,
): SlotResult {
  const dow = dayOfWeek(date);
  const when = formatLong(date);
  if (dow === 0 || dow === 6) {
    return { ok: false, code: "CLINIC_CLOSED", reason: `The clinic is closed on ${when}.` };
  }
  if (!doc.workDays.includes(dow)) {
    return { ok: false, code: "DOCTOR_OFF", reason: `${doc.name} does not work on ${when.split(" ")[0]}s.` };
  }
  const m = toMinutes(time);
  if (m % SLOT_MINUTES !== 0) {
    return { ok: false, code: "NOT_ON_GRID", reason: `Appointments start on the hour or half hour (e.g. 10:00, 10:30).` };
  }
  if (m < toMinutes(doc.startTime) || m + SLOT_MINUTES > toMinutes(doc.endTime)) {
    const last = fromMinutes(toMinutes(doc.endTime) - SLOT_MINUTES);
    return {
      ok: false,
      code: "OUTSIDE_HOURS",
      reason: `${doc.name} sees patients ${doc.startTime}–${doc.endTime}; the last slot is ${last}.`,
    };
  }
  if (isPast(date, time, clock)) {
    return { ok: false, code: "IN_PAST", reason: `${formatLong(date, time)} is in the past.` };
  }
  if (takenTimes.has(time)) {
    return { ok: false, code: "TAKEN", reason: `${formatLong(date, time)} is already booked.` };
  }
  return { ok: true };
}

/**
 * Nearest free slots: same day (closest in time first), then the following
 * working days. `booked` = all BOOKED {date,time} for this doctor in the horizon.
 */
export function nearestFreeSlots(
  doc: DoctorSchedule,
  date: string,
  time: string | null,
  booked: { date: string; time: string }[],
  clock: Clock,
  n = 3,
  horizonDays = 14,
): { date: string; time: string }[] {
  const takenByDate = new Map<string, Set<string>>();
  for (const b of booked) {
    if (!takenByDate.has(b.date)) takenByDate.set(b.date, new Set());
    takenByDate.get(b.date)!.add(b.time);
  }
  const start = date < clock.today ? clock.today : date;
  const out: { date: string; time: string }[] = [];
  for (let i = 0; i < horizonDays && out.length < n; i++) {
    const d = addDays(start, i);
    const taken = takenByDate.get(d) ?? new Set<string>();
    let free = slotsForDay(doc).filter((t) => validateSlot(doc, d, t, taken, clock).ok);
    if (i === 0 && time) {
      const target = toMinutes(time);
      free = free.sort((a, b) => Math.abs(toMinutes(a) - target) - Math.abs(toMinutes(b) - target));
    }
    for (const t of free) {
      if (out.length >= n) break;
      out.push({ date: d, time: t });
    }
  }
  return out;
}
