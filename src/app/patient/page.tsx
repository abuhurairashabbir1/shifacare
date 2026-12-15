import { redirect } from "next/navigation";
import { clinicToday, formatShort } from "@/lib/clinicDate";
import { getSession } from "@/lib/session";

// TODO (B): chat assistant with live agent trace + "My appointments" panel.
export default async function PatientPage() {
  const s = await getSession();
  if (!s || s.role !== "PATIENT") redirect("/login");
  return (
    <main className="p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Hello, {s.name}</h1>
        <span className="rounded-full bg-teal-50 px-3 py-1 text-sm text-teal-800">
          Clinic date: {formatShort(clinicToday())}
        </span>
      </header>
      <p className="mt-6 text-slate-500">Chat assistant coming soon.</p>
    </main>
  );
}
