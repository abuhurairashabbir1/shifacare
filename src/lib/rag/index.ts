// RAG over clinic information: pgvector cosine similarity, with Postgres
// full-text search as a fallback (no embedding key, or embedding failure).
import { cosineDistance, sql } from "drizzle-orm";
import OpenAI from "openai";
import { db, schema } from "@/db";
import { KNOWLEDGE } from "./knowledge";

export const EMBED_DIM = 768;
const MIN_SIMILARITY = 0.55;
const STOPWORDS = new Set(
  "the and for are was what whats where when which who how can could should would you your our with this that from have has about there their please tell know want need does into kya hai hain kaise kahan kab mein main mujhe aap".split(" "),
);

function embedClient() {
  const apiKey = process.env.EMBED_API_KEY;
  const model = process.env.EMBED_MODEL;
  if (!apiKey || !model) return null;
  const baseURL = process.env.EMBED_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/";
  return { client: new OpenAI({ apiKey, baseURL, timeout: 10_000, maxRetries: 0 }), model };
}

async function embed(texts: string[]): Promise<number[][] | null> {
  const c = embedClient();
  if (!c) return null;
  try {
    const res = await c.client.embeddings.create({ model: c.model, input: texts, dimensions: EMBED_DIM });
    const vectors = res.data.map((d) => d.embedding as number[]);
    return vectors.every((v) => v.length === EMBED_DIM) ? vectors : null;
  } catch (e) {
    console.warn("[rag] embedding failed, using full-text search", (e as Error).message);
    return null;
  }
}

/** Load the knowledge base (run by db:seed; Reset does not touch it). */
export async function seedKnowledge() {
  const vectors = await embed(KNOWLEDGE.map((k) => `${k.title}\n${k.content}`));
  await db.delete(schema.knowledgeChunks);
  await db.insert(schema.knowledgeChunks).values(
    KNOWLEDGE.map((k, i) => ({ title: k.title, content: k.content, embedding: vectors?.[i] ?? null })),
  );
  return { chunks: KNOWLEDGE.length, embedded: Boolean(vectors) };
}

export type Retrieved = { title: string; content: string; score: number; method: "vector" | "keyword" };

export async function searchClinicInfo(query: string, k = 3): Promise<Retrieved[]> {
  const [qv] = (await embed([query])) ?? [];
  if (qv) {
    const similarity = sql<number>`1 - (${cosineDistance(schema.knowledgeChunks.embedding, qv)})`;
    const rows = await db
      .select({ title: schema.knowledgeChunks.title, content: schema.knowledgeChunks.content, score: similarity })
      .from(schema.knowledgeChunks)
      .where(sql`${schema.knowledgeChunks.embedding} is not null`)
      .orderBy(sql`${similarity} desc`)
      .limit(k);
    // Embeddings worked: trust them. Nothing above the threshold = off-topic → no results.
    return rows
      .filter((r) => Number(r.score) >= MIN_SIMILARITY)
      .map((r) => ({ ...r, score: Number(r.score), method: "vector" as const }));
  }

  // Keyword fallback (only when embeddings are unavailable): OR of meaningful words, ranked by ts_rank.
  const words = (query.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOPWORDS.has(w));
  if (!words.length) return [];
  const tsq = words.join(" | ");
  const doc = sql`to_tsvector('simple', ${schema.knowledgeChunks.title} || ' ' || ${schema.knowledgeChunks.content})`;
  const rank = sql<number>`ts_rank(${doc}, to_tsquery('simple', ${tsq}))`;
  const rows = await db
    .select({ title: schema.knowledgeChunks.title, content: schema.knowledgeChunks.content, score: rank })
    .from(schema.knowledgeChunks)
    .where(sql`${doc} @@ to_tsquery('simple', ${tsq})`)
    .orderBy(sql`${rank} desc`)
    .limit(k);
  return rows.map((r) => ({ ...r, score: Number(r.score), method: "keyword" as const }));
}
