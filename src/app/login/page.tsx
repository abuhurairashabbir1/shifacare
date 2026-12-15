"use client";

import { useState } from "react";

const DEMO = [
  ["reception@shifacare.example", "Reception"],
  ["bilal@shifacare.example", "Bilal (patient)"],
  ["usama@shifacare.example", "Usama (patient)"],
  ["rabia@shifacare.example", "Rabia (patient)"],
  ["hira@shifacare.example", "Hira (patient)"],
];

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Login failed.");
      // Go straight to the role's screen with a full page load (fresh session
      // cookie, no client-side redirect hop through "/").
      const target = data.role === "RECEPTION" ? "/reception" : data.role === "DOCTOR" ? "/doctor" : "/patient";
      window.location.assign(target);
      return;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center bg-slate-50 p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-semibold text-slate-900">ShifaCare Family Clinic</h1>
          <p className="text-sm text-slate-500">AI appointment assistant</p>
        </div>
        <form onSubmit={submit} className="space-y-3 rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <input
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
            type="email" placeholder="Email" autoComplete="username"
            value={email} onChange={(e) => setEmail(e.target.value)} required
          />
          <input
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
            type="password" placeholder="Password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} required
          />
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <button
            disabled={busy}
            className="w-full rounded-lg bg-teal-600 py-2 font-medium text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="rounded-xl bg-white p-4 text-sm ring-1 ring-slate-200">
          <p className="mb-2 font-medium text-slate-700">Demo accounts (password: Demo123!)</p>
          <ul className="space-y-1">
            {DEMO.map(([e, label]) => (
              <li key={e}>
                <button type="button" className="text-teal-700 hover:underline" onClick={() => { setEmail(e); setPassword("Demo123!"); }}>
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
