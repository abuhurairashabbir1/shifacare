"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Header, SecurityFooter } from "@/components/Header";

type Step = { icon: "search" | "calendar" | "ok" | "fail" | "doc"; text: string };
type Card = { id: string; token: string; action: "BOOK" | "RESCHEDULE" | "CANCEL"; doctor: string; old: string | null; new: string | null; expiresAt: string };
type Slot = { date: string; time: string; label: string };
type Item =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; steps?: Step[]; error?: boolean }
  | { kind: "card"; card: Card; state: "open" | "confirmed" | "declined" | "failed" }
  | { kind: "slots"; doctorId: number; options: Slot[]; used?: boolean };
type Appt = { id: number; doctor: string; speciality: string; label: string };

const ICON: Record<Step["icon"], string> = { search: "🔍", calendar: "📅", ok: "✅", fail: "⚠️", doc: "📖" };

const EXAMPLES = [
  "I'm busy the day after tomorrow, move my appointment to Friday, same time",
  "Book me with the dentist on Wednesday at 4",
  "parson busy hoon, Friday kar do",
  "What are the dentist's fees?",
];

export function PatientApp({ name, clinicDate }: { name: string; clinicDate: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [live, setLive] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [appts, setAppts] = useState<Appt[] | null>(null);
  const [flash, setFlash] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadAppts = useCallback(async (highlight = false) => {
    const res = await fetch("/api/me/appointments", { cache: "no-store" });
    if (res.ok) {
      setAppts((await res.json()).appointments);
      if (highlight) {
        setFlash(true);
        setTimeout(() => setFlash(false), 2000);
      }
    }
  }, []);

  useEffect(() => {
    loadAppts();
    fetch("/api/chat/history", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((d: { messages: { role: string; content: string }[] }) =>
        setItems(d.messages.map((m) => (m.role === "user" ? { kind: "user", text: m.content } : { kind: "assistant", text: m.content }))),
      );
  }, [loadAppts]);

  // Braces matter: scrollIntoView() returns a Promise in current Chrome, and an
  // arrow-expression body would hand it to React as a "cleanup function" → crash.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [items, live]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput("");
    setBusy(true);
    setLive([{ icon: "search", text: "Understanding your request…" }]);
    setItems((x) => [...x.map((i) => (i.kind === "slots" ? { ...i, used: true } : i)), { kind: "user", text }]);

    const steps: Step[] = [];
    const extra: Item[] = [];
    let reply: Item | null = null;
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text }) });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "The assistant is unavailable right now. Your appointments are unchanged.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const e = JSON.parse(line);
          if (e.type === "step") {
            steps.push({ icon: e.icon, text: e.text });
            setLive([...steps]);
          } else if (e.type === "card") extra.push({ kind: "card", card: e.proposal, state: "open" });
          else if (e.type === "slots") extra.push({ kind: "slots", doctorId: e.doctorId, options: e.options });
          else if (e.type === "message") reply = { kind: "assistant", text: e.text, steps: [...steps] };
          else if (e.type === "error") reply = { kind: "assistant", text: e.text, steps: [...steps], error: true };
          else if (e.type === "refresh") loadAppts(true);
        }
      }
    } catch (err) {
      reply = { kind: "assistant", text: err instanceof Error ? err.message : "Something went wrong.", error: true };
    } finally {
      const cardFirst = extra.filter((i) => i.kind === "card");
      setItems((x) => [
        ...x,
        ...(reply ? [reply] : cardFirst.length ? [{ kind: "assistant" as const, text: "Please check the details and confirm:", steps: [...steps] }] : []),
        ...extra,
      ]);
      setLive([]);
      setBusy(false);
    }
  }

  async function decide(card: Card, confirm: boolean) {
    setItems((x) => x.map((i) => (i.kind === "card" && i.card.id === card.id ? { ...i, state: confirm ? "confirmed" : "declined" } : i)));
    if (confirm) setLive([{ icon: "calendar", text: "Saving your change…" }]);
    const res = await fetch(confirm ? "/api/confirm" : "/api/decline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirm ? { proposalId: card.id, token: card.token } : { proposalId: card.id }),
    });
    const data = await res.json().catch(() => ({}));
    setLive([]);
    if (confirm && !data.ok) {
      setItems((x) => [
        ...x.map((i) => (i.kind === "card" && i.card.id === card.id ? { ...i, state: "failed" as const } : i)),
        { kind: "assistant", text: data.reason ?? "That didn't work. Nothing was changed.", error: true },
        ...(data.alternatives?.length ? [{ kind: "slots" as const, doctorId: 0, options: data.alternatives }] : []),
      ]);
      return;
    }
    setItems((x) => [...x, { kind: "assistant", text: data.message ?? (confirm ? "Done." : "Okay, nothing was changed.") }]);
    if (confirm) loadAppts(true);
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Header title={`Patient · ${name}`} clinicDate={clinicDate} />
      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-[1fr_340px]">
        {/* Chat */}
        <section className="flex h-[calc(100vh-130px)] min-h-[480px] flex-col rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold text-slate-900">Booking assistant</h2>
            <p className="text-xs text-slate-500">Book, move or cancel in plain English or Roman Urdu.</p>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {items.length === 0 && (
              <div className="space-y-2">
                <p className="text-sm text-slate-500">Assalam-o-Alaikum {name.split(" ")[0]}! Try:</p>
                {EXAMPLES.map((e) => (
                  <button key={e} onClick={() => send(e)} className="block w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:border-teal-400 hover:bg-teal-50">
                    {e}
                  </button>
                ))}
              </div>
            )}
            {items.map((it, i) => <ChatItem key={i} item={it} onDecide={decide} onPick={(s) => send(`I'll take ${s.label}`)} busy={busy} />)}
            {live.length > 0 && (
              <div className="max-w-[85%] rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200" aria-live="polite">
                {live.map((s, i) => (
                  <p key={i} className={`flex items-center gap-2 text-sm ${i === live.length - 1 ? "text-slate-800" : "text-slate-400"}`}>
                    <span>{ICON[s.icon]}</span>
                    {s.text}
                    {i === live.length - 1 && <span className="ml-1 inline-block h-2 w-2 animate-pulse rounded-full bg-teal-500" />}
                  </p>
                ))}
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex gap-2 border-t border-slate-100 p-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={busy ? "Working…" : "Type your request…"}
              disabled={busy}
              maxLength={500}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none disabled:bg-slate-50"
            />
            <button disabled={busy || !input.trim()} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50">
              Send
            </button>
          </form>
        </section>

        {/* My appointments */}
        <aside className={`h-fit rounded-xl bg-white p-4 shadow-sm ring-1 transition-colors ${flash ? "ring-2 ring-teal-400 bg-teal-50" : "ring-slate-200"}`}>
          <h2 className="mb-3 font-semibold text-slate-900">My appointments</h2>
          {appts === null ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : appts.length === 0 ? (
            <p className="text-sm text-slate-500">No upcoming appointments.</p>
          ) : (
            <ul className="space-y-2">
              {appts.map((a) => (
                <li key={a.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-sm font-medium text-slate-900">{a.label}</p>
                  <p className="text-xs text-slate-500">{a.doctor} · {a.speciality}</p>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </main>
      <SecurityFooter />
    </div>
  );
}

/** Models sometimes use **bold**; show it as bold instead of raw asterisks (no HTML injection: React escapes text). */
function renderBold(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}

function ChatItem({ item, onDecide, onPick, busy }: { item: Item; onDecide: (c: Card, ok: boolean) => void; onPick: (s: Slot) => void; busy: boolean }) {
  if (item.kind === "user") {
    return <div className="ml-auto max-w-[85%] rounded-xl bg-teal-600 px-3 py-2 text-sm text-white">{item.text}</div>;
  }
  if (item.kind === "assistant") {
    return (
      <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ring-1 ${item.error ? "bg-red-50 text-red-800 ring-red-200" : "bg-white text-slate-800 ring-slate-200"}`}>
        {item.steps && item.steps.length > 0 && (
          <details className="mb-1 text-xs text-slate-500">
            <summary className="cursor-pointer select-none">✓ {item.steps.length} check{item.steps.length > 1 ? "s" : ""}</summary>
            <ul className="mt-1 space-y-0.5">
              {item.steps.map((s, i) => <li key={i}>{ICON[s.icon]} {s.text}</li>)}
            </ul>
          </details>
        )}
        <p className="whitespace-pre-wrap">{renderBold(item.text)}</p>
      </div>
    );
  }
  if (item.kind === "slots") {
    if (!item.options.length) return null;
    return (
      <div className="flex max-w-[85%] flex-wrap gap-2">
        {item.options.map((s) => (
          <button key={s.date + s.time} disabled={busy || item.used} onClick={() => onPick(s)} className="rounded-full border border-teal-300 bg-teal-50 px-3 py-1 text-xs text-teal-800 hover:bg-teal-100 disabled:opacity-50">
            {s.label}
          </button>
        ))}
      </div>
    );
  }
  const { card, state } = item;
  const title = card.action === "BOOK" ? "Book appointment" : card.action === "RESCHEDULE" ? "Move appointment" : "Cancel appointment";
  return (
    <div className="max-w-[85%] rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{title} · {card.doctor}</p>
      <div className="my-2 text-sm text-slate-800">
        {card.old && <p><span className="text-slate-500">From:</span> <span className={card.new ? "line-through decoration-slate-400" : ""}>{card.old}</span></p>}
        {card.new && <p><span className="text-slate-500">{card.old ? "To:" : "When:"}</span> <strong>{card.new}</strong></p>}
      </div>
      {state === "open" ? (
        <div className="flex gap-2">
          <button onClick={() => onDecide(card, true)} className="rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-teal-700">Confirm</button>
          <button onClick={() => onDecide(card, false)} className="rounded-lg bg-white px-4 py-1.5 text-sm text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Cancel</button>
          <span className="self-center text-xs text-slate-500">Nothing changes until you confirm.</span>
        </div>
      ) : (
        <p className="text-xs font-medium text-slate-600">
          {state === "confirmed" ? "✅ Confirmed" : state === "declined" ? "✖ Not changed" : "⚠️ Could not be saved"}
        </p>
      )}
    </div>
  );
}
