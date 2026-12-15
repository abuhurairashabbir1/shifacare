// AI provider chain + key pool + model ladder.
// Env per provider n: AI_n_BASE_URL, AI_n_API_KEYS (comma-separated), AI_n_MODEL (comma-separated, best first).
// Order tried: provider 1 → model 1 → every usable key, then model 2 …, then provider 2 …
// A (key, model) pair that hits 429 is benched for 60 s, shared via the DB so all
// serverless instances agree. Keys are never stored or logged, only a short hash.
import { createHash } from "node:crypto";
import { gt, inArray } from "drizzle-orm";
import OpenAI from "openai";
import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { db, schema } from "@/db";

const COOLDOWN_MS = 60_000;
const TIMEOUT_MS = 20_000;

type Provider = { name: string; baseURL: string; models: string[]; keys: string[] };

const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const hash = (key: string, model: string) => createHash("sha256").update(`${key}|${model}`).digest("hex").slice(0, 16);
const keyId = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 8);

export function providers(): Provider[] {
  const out: Provider[] = [];
  for (let i = 1; i <= 6; i++) {
    const baseURL = process.env[`AI_${i}_BASE_URL`];
    const models = list(process.env[`AI_${i}_MODEL`]);
    const keys = list(process.env[`AI_${i}_API_KEYS`]);
    if (baseURL && models.length && keys.length) out.push({ name: new URL(baseURL).hostname, baseURL, models, keys });
  }
  return out;
}

const rr = new Map<string, number>(); // round-robin cursor per provider (per instance)

async function benchedSet(): Promise<Set<string>> {
  try {
    const rows = await db
      .select({ keyHash: schema.keyCooldowns.keyHash })
      .from(schema.keyCooldowns)
      .where(gt(schema.keyCooldowns.until, new Date()));
    return new Set(rows.map((r) => r.keyHash));
  } catch {
    return new Set();
  }
}

async function bench(key: string, model: string) {
  const until = new Date(Date.now() + COOLDOWN_MS);
  await db
    .insert(schema.keyCooldowns)
    .values({ keyHash: hash(key, model), until })
    .onConflictDoUpdate({ target: schema.keyCooldowns.keyHash, set: { until } })
    .catch(() => {});
}

export class AllProvidersFailed extends Error {}

/** One chat completion, walking the provider → model → key ladder. */
export async function complete(
  params: Omit<ChatCompletionCreateParamsNonStreaming, "model">,
): Promise<{ completion: ChatCompletion; provider: string; model: string }> {
  const chain = providers();
  if (!chain.length) throw new AllProvidersFailed("No AI provider configured.");
  const benched = await benchedSet();
  let lastError: unknown;

  for (const p of chain) {
    const start = rr.get(p.name) ?? 0;
    rr.set(p.name, (start + 1) % p.keys.length);
    const keys = p.keys.map((_, i) => p.keys[(start + i) % p.keys.length]);

    for (const model of p.models) {
      for (const key of keys) {
        if (benched.has(hash(key, model))) continue;
        try {
          const client = new OpenAI({ apiKey: key, baseURL: p.baseURL, timeout: TIMEOUT_MS, maxRetries: 0 });
          const completion = await client.chat.completions.create({ ...params, model });
          if (!completion.choices?.length) throw Object.assign(new Error("empty response"), { status: 502 });
          return { completion, provider: p.name, model };
        } catch (e) {
          lastError = e;
          const status = (e as { status?: number }).status;
          if (status === 429) await bench(key, model);
          console.warn(`[ai] ${p.name} ${model} key#${keyId(key)} failed (${status ?? "network"}): ${(e as Error).message?.slice(0, 120)}`);
          // 400/404: this model can't serve the request on this provider; other keys won't help.
          if (status === 400 || status === 404) break;
        }
      }
    }
  }
  throw new AllProvidersFailed(String(lastError));
}

/** For the reception health badge: usable (key, model) pairs per provider. */
export async function health() {
  const chain = providers();
  const all = chain.flatMap((p) => p.models.flatMap((m) => p.keys.map((k) => hash(k, m))));
  const rows = all.length ? await db.select().from(schema.keyCooldowns).where(inArray(schema.keyCooldowns.keyHash, all)) : [];
  const benched = new Set(rows.filter((r) => r.until > new Date()).map((r) => r.keyHash));
  return chain.map((p) => {
    const pairs = p.models.flatMap((m) => p.keys.map((k) => hash(k, m)));
    return { provider: p.name, models: p.models, usable: pairs.filter((h) => !benched.has(h)).length, total: pairs.length };
  });
}
