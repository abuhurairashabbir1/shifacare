"use client";


export function Header({ title, subtitle, clinicDate, children }: { title: string; subtitle?: string; clinicDate: string; children?: React.ReactNode }) {
  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    // Full page load on purpose: clears all client state after logout.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-teal-600 font-bold text-white">S</div>
          <div>
            <p className="text-sm font-semibold text-slate-900">ShifaCare Family Clinic</p>
            <p className="text-xs text-slate-500">{title}{subtitle ? ` · ${subtitle}` : ""}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {children}
          <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800 ring-1 ring-teal-200">
            Clinic date: {clinicDate}
          </span>
          <button onClick={logout} className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}

export function SecurityFooter() {
  return (
    <p className="py-4 text-center text-xs text-slate-400">
      🔒 AI has read-only access · Changes need your confirmation · Every action is audited
    </p>
  );
}
