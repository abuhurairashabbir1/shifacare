// Run with: npm run db:seed  (reads .env.local)
import { config } from "dotenv";
config({ path: ".env.local" });

async function main() {
  const { ensureBaseData, resetDemoData } = await import("../src/db/seed");
  const { seedKnowledge } = await import("../src/lib/rag");
  await ensureBaseData();
  await resetDemoData();
  const k = await seedKnowledge();
  console.log(`Seeded: 3 doctors, 8 demo accounts, 3 appointments, ${k.chunks} clinic-info chunks (${k.embedded ? "with embeddings" : "keyword search only: set EMBED_API_KEY/EMBED_MODEL and re-run for vectors"}).`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
