// Runs before drizzle-kit push: enables pgvector (for RAG embeddings).
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local" });

async function main() {
  const sql = postgres((process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL)!, { max: 1, prepare: false });
  await sql`create extension if not exists vector`;
  console.log("pgvector enabled.");
  await sql.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
