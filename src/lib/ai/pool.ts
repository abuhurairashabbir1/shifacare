// AI provider chain + key pool.
// Env: AI_1_BASE_URL / AI_1_API_KEYS (comma-separated) / AI_1_MODEL, AI_2_..., AI_3_...
// Keys rotate round-robin; a key that hits 429 is benched for 60 s (shared via DB
// so all serverless instances agree). When a provider has no usable key → next provider.
import { createHash } from "node:crypto";
import { gt, inArray } from "drizzle-orm";
import OpenAI from "openai";
import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { db, schema } from "@/db";

const COOLDOWN_MS = 60_000;
const TIMEOUT_MS = 20_000;

type Provider = { name: string; baseURL: string; model: string; keys: string[] };

const hash = (k: string) => createHash("sha256").update(k).digest("hex").slice(0, 16);

export function providers(): Provider[] {
  const out: Provider[] = [];
  for (let i = 1; i <= 5; i++) {
    const baseURL = process.env[`AI_${i}_BASE_URL`];
    const model = process.env[`AI_${i}_MODEL`];
    const keys = (process.env[`AI_${i}_API_KEYS`] ?? "").split(",").map((k) => k.trim()).filter(Boolean);
    if (baseURL && model && keys.length) out.push({ name: new URL(baseURL).hostname, baseURL, model, keys });
  }
  return out;
}

const rr = new Map<string, number>(); // round-robin cursor per provider (per instance)

async function benchedHashes(hashes: string[]): Promise<Set<string>> {
  if (!hashes.length) return new Set();
  try {
    const rows = await db
      .select({ keyHash: schema.keyCooldowns.keyHash })
      .from(schema.keyCooldowns)
      .where(gt(schema.keyCooldowns.until, new Date()));
    const set = new Set(rows.map((r) => r.keyHash));
    return new Set(hashes.filter((h) => set.has(h)));
  } catch {
    return new Set();
  }
}

async function bench(key: string) {
  const until = new Date(Date.now() + COOLDOWN_MS);
  await db
    .insert(schema.keyCooldowns)
    .values({ keyHash: hash(key), until })
    .onConflictDoUpdate({ target: schema.keyCooldowns.keyHash, set: { until } })
    .catch(() => {});
}

export class AllProvidersFailed extends Error {}

/** One chat completion, trying every usable key of every provider in order. */
export async function complete(
  params: Omit<ChatCompletionCreateParamsNonStreaming, "model">,
): Promise<{ completion: ChatCompletion; provider: string }> {
  const chain = providers();
  if (!chain.length) throw new AllProvidersFailed("No AI provider configured.");
  let lastError: unknown;

  for (const p of chain) {
    const benched = await benchedHashes(p.keys.map(hash));
    const start = rr.get(p.name) ?? 0;
    const order = p.keys.map((_, i) => p.keys[(start + i) % p.keys.length]).filter((k) => !benched.has(hash(k)));
    rr.set(p.name, (start + 1) % p.keys.length);

    for (const key of order) {
      try {
        const client = new OpenAI({ apiKey: key, baseURL: p.baseURL, timeout: TIMEOUT_MS, maxRetries: 0 });
        const completion = await client.chat.completions.create({ ...params, model: p.model });
        return { completion, provider: p.name };
      } catch (e) {
        lastError = e;
        const status = (e as { status?: number }).status;
        if (status === 429) await bench(key);
        // 401/403: bad key → try next key. 5xx/timeout → try next key/provider.
        console.warn(`[ai] ${p.name} key ${hash(key)} failed (${status ?? "network"})`);
      }
    }
  }
  throw new AllProvidersFailed(String(lastError));
}

/** For the reception health badge: usable keys per provider. */
export async function health() {
  const chain = providers();
  const all = chain.flatMap((p) => p.keys.map(hash));
  const rows = all.length
    ? await db.select().from(schema.keyCooldowns).where(inArray(schema.keyCooldowns.keyHash, all))
    : [];
  const benched = new Set(rows.filter((r) => r.until > new Date()).map((r) => r.keyHash));
  return chain.map((p) => ({
    provider: p.name,
    model: p.model,
    usable: p.keys.filter((k) => !benched.has(hash(k))).length,
    total: p.keys.length,
  }));
}
