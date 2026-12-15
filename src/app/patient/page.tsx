import { redirect } from "next/navigation";
import { clinicToday, formatShort } from "@/lib/clinicDate";
import { getSession } from "@/lib/session";
import { PatientApp } from "./PatientApp";

export const dynamic = "force-dynamic";

export default async function PatientPage() {
  const s = await getSession();
  if (!s || s.role !== "PATIENT") redirect("/login");
  return <PatientApp name={s.name} clinicDate={formatShort(clinicToday())} />;
}
