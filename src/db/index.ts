import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// DATABASE_URL locally; POSTGRES_URL is what the Supabase↔Vercel integration sets.
// Strip Supabase's informational "supa" query param: postgres.js would forward
// unknown params to the server as connection settings.
function connectionString(): string {
  const raw = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!raw) throw new Error("DATABASE_URL (or POSTGRES_URL) is not set");
  const url = new URL(raw);
  url.searchParams.delete("supa");
  url.searchParams.delete("pgbouncer");
  return url.toString();
}

// Reuse one connection across hot reloads in dev and warm serverless invocations.
const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

const client =
  globalForDb.pg ??
  postgres(connectionString(), {
    max: 5,
    prepare: false, // required for Supabase / Neon transaction poolers
  });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema });
export { schema };
