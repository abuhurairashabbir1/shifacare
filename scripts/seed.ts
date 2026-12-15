// Run with: npm run db:seed  (reads .env.local)
import { config } from "dotenv";
config({ path: ".env.local" });

async function main() {
  const { ensureBaseData, resetDemoData } = await import("../src/db/seed");
  await ensureBaseData();
  await resetDemoData();
  console.log("Seeded: 3 doctors, 8 demo accounts, 3 appointments.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
