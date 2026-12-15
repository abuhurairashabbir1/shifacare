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

type Db = ReturnType<typeof drizzle<typeof schema>>;

// LAZY: the connection is created on first query, not at import time, so
// `next build` (which imports every route) never needs database env vars.
// One client is reused across hot reloads and warm serverless invocations.
const globalForDb = globalThis as unknown as { db?: Db };

function getDb(): Db {
  if (!globalForDb.db) {
    const client = postgres(connectionString(), {
      max: 5,
      prepare: false, // required for Supabase / Neon transaction poolers
    });
    globalForDb.db = drizzle(client, { schema });
  }
  return globalForDb.db;
}

export const db = new Proxy({} as Db, {
  get(_target, prop) {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export { schema };
