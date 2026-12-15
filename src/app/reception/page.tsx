import { redirect } from "next/navigation";
import { listDoctors } from "@/lib/booking";
import { clinicToday, formatShort } from "@/lib/clinicDate";
import { getSession } from "@/lib/session";
import { ReceptionApp } from "./ReceptionApp";

export const dynamic = "force-dynamic";

export default async function ReceptionPage() {
  const s = await getSession();
  if (!s || s.role !== "RECEPTION") redirect("/login");
  const doctors = (await listDoctors()).map((d) => ({ id: d.id, name: d.name }));
  return <ReceptionApp clinicDate={formatShort(clinicToday())} doctors={doctors} />;
}
