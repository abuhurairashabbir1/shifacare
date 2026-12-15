// The ONLY module that reads the clinic demo date (challenge requirement).
// Dates are plain "YYYY-MM-DD" strings and times are "HH:mm", both clinic-local
// (Asia/Karachi). We do date maths in UTC on purpose so the server's own
// timezone can never shift a day.

export function clinicToday(): string {
  return process.env.CLINIC_TODAY ?? "2026-12-15";
}

export function clinicNowTime(): string {
  return process.env.CLINIC_NOW_TIME ?? "09:00";
}

function toUtcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function addDays(date: string, n: number): string {
  const d = toUtcDate(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday */
export function dayOfWeek(date: string): number {
  return toUtcDate(date).getUTCDay();
}

/** "Tue 15 Dec 2026" */
export function formatShort(date: string): string {
  return toUtcDate(date).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).replace(",", "");
}

/** "Friday 18 December 2026 at 11:00" */
export function formatLong(date: string, time?: string): string {
  const d = toUtcDate(date).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).replace(",", "");
  return time ? `${d} at ${time}` : d;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Calendar table for the AI system prompt, so relative words
 * ("parson", "next Monday", "Friday") resolve from CLINIC_TODAY.
 */
export function calendarTable(days = 14): string {
  const today = clinicToday();
  const lines = [`- ${formatLong(today)} (${today}) = TODAY (aaj)`];
  for (let i = 1; i < days; i++) {
    const date = addDays(today, i);
    const dow = dayOfWeek(date);
    const labels: string[] = [];
    if (i === 1) labels.push("tomorrow (kal)");
    if (i === 2) labels.push("day after tomorrow (parson)");
    if (i <= 7) labels.push(`${WEEKDAYS[dow]}`, `next ${WEEKDAYS[dow]}`);
    else labels.push(`${WEEKDAYS[dow]} after next`);
    if (dow === 0 || dow === 6) labels.push("CLINIC CLOSED");
    lines.push(`- ${formatLong(date)} (${date}) = ${labels.join(" / ")}`);
  }
  return lines.join("\n");
}
