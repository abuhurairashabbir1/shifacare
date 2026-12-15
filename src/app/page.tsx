import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";

export default async function Home() {
  const s = await getSession();
  if (!s) redirect("/login");
  redirect(s.role === "RECEPTION" ? "/reception" : s.role === "DOCTOR" ? "/doctor" : "/patient");
}
