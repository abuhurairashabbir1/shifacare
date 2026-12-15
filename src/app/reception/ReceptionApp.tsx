"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Header, SecurityFooter } from "@/components/Header";

type Row = {
  id: number;
  patient: string;
  doctor: string;
  doctorId: number;
  date: string;
  time: string;
  label: string;
  status: "BOOKED" | "CANCELLED";
  reason: string | null;
  history: { at: string; text: string }[];
};
type Health = { provider: string; usable: number; total: number }[];

const POLL_MS = 3000;

export function ReceptionApp({ clinicDate, doctors }: { clinicDate: string; doctors: { id: number; name: string }[] }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [doctor, setDoctor] = useState("");
  const [date, setDate] = useState("");
  const [highlight, setHighlight] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const since = useRef<string | null>(null);

  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (doctor) q.set("doctor", doctor);
    if (date) q.set("date", date);
    if (since.current) q.set("since", since.current);
    try {
      const res = await fetch(`/api/admin/appointments?${q}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setRows(data.appointments);
      setError(null);
      if (since.current && data.changedIds.length) {
        setHighlight(new Set(data.changedIds));
        setTimeout(() => setHighlight(new Set()), 4000);
      }
      since.current = data.serverTime;
    } catch {
      setError("Couldn't refresh appointments. Retrying…");
    }
  }, [doctor, date]);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    fetch("/api/admin/ai-health").then((r) => (r.ok ? r.json() : null)).then((d) => d && setHealth(d.providers));
  }, []);

  async function reset() {
    setResetting(true);
    setNotice(null);
    const res = await fetch("/api/admin/reset", { method: "POST" });
    setResetting(false);
    since.current = null;
    setNotice(res.ok ? "Demo data restored: 3 seed appointments, chats cleared." : "Reset failed. Please try again.");
    load();
  }

  const booked = rows?.filter((r) => r.status === "BOOKED").length ?? 0;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Header title="Reception" clinicDate={clinicDate}>
        <span className="flex items-center gap-1.5 text-xs text-emerald-700">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> Live
        </span>
      </Header>
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
        <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <label className="text-sm">
            <span className="mb-1 block text-xs text-slate-500">Doctor</span>
            <select value={doctor} onChange={(e) => { since.current = null; setDoctor(e.target.value); }} className="rounded-lg border border-slate-300 px-3 py-2">
              <option value="">All doctors</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-slate-500">Date</span>
            <input type="date" value={date} onChange={(e) => { since.current = null; setDate(e.target.value); }} className="rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          {(doctor || date) && (
            <button onClick={() => { since.current = null; setDoctor(""); setDate(""); }} className="px-2 py-2 text-sm text-slate-500 hover:text-slate-800">Clear filters</button>
          )}
          <div className="ml-auto flex items-center gap-3">
            {health && (
              <span className="hidden text-xs text-slate-500 md:inline" title="Usable AI keys per provider">
                AI: {health.map((h) => `${h.provider.split(".").slice(-2, -1)[0]} ${h.usable}/${h.total}`).join(" · ")}
              </span>
            )}
            <button onClick={reset} disabled={resetting} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60">
              {resetting ? "Resetting…" : "Reset demo data"}
            </button>
          </div>
        </div>

        {notice && <p className="rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">{notice}</p>}
        {error && <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800 ring-1 ring-amber-200">{error}</p>}

        <section className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold text-slate-900">All appointments</h2>
            <span className="text-xs text-slate-500">{booked} booked</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Patient</th>
                  <th className="px-4 py-2">Doctor</th>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Time</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">History</th>
                </tr>
              </thead>
              <tbody>
                {rows === null && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">Loading…</td></tr>}
                {rows?.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No appointments match.</td></tr>}
                {rows?.map((r) => (
                  <Fragment key={r.id}>
                    <tr className={`border-t border-slate-100 transition-colors duration-700 ${highlight.has(r.id) ? "bg-amber-100" : ""} ${r.status === "CANCELLED" ? "text-slate-400" : ""}`}>
                      <td className="px-4 py-2 font-medium">{r.patient}{r.reason ? <span className="block text-xs font-normal text-slate-400">{r.reason}</span> : null}</td>
                      <td className="px-4 py-2">{r.doctor}</td>
                      <td className="px-4 py-2">{r.label.split(" at ")[0]}</td>
                      <td className="px-4 py-2 tabular-nums">{r.time}</td>
                      <td className="px-4 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs ${r.status === "BOOKED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{r.status}</span>
                      </td>
                      <td className="px-4 py-2">
                        {r.history.length ? (
                          <button onClick={() => setOpen(open === r.id ? null : r.id)} className="text-xs text-teal-700 hover:underline">
                            {r.history.length} change{r.history.length > 1 ? "s" : ""} {open === r.id ? "▲" : "▼"}
                          </button>
                        ) : <span className="text-xs text-slate-300">—</span>}
                      </td>
                    </tr>
                    {open === r.id && (
                      <tr className="bg-slate-50">
                        <td colSpan={6} className="px-4 py-2">
                          <ul className="space-y-1 text-xs text-slate-600">
                            {r.history.map((h, i) => (
                              <li key={i}>
                                <span className="text-slate-400">{new Date(h.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" })}</span> · {h.text}
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <SecurityFooter />
    </div>
  );
}
