import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";

// Optional bonus screen (cut first if short on time).
export default async function DoctorPage() {
  const s = await getSession();
  if (!s || s.role !== "DOCTOR") redirect("/login");
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">{s.name}</h1>
      <p className="mt-6 text-slate-500">Doctor schedule coming soon.</p>
    </main>
  );
}
