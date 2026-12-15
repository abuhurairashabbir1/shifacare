// MCP server for the reception desk (Model Context Protocol, Streamable HTTP
// transport, stateless JSON responses). Hand-written JSON-RPC, ~100 lines.
// Exposes the SAME tool registry as the patient chat, reception scope only,
// READ-ONLY (no proposal or write tools). Every call is audited with channel=mcp.
// Auth: Authorization: Bearer <MCP_TOKEN>.
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Actor } from "@/lib/booking";
import { runTool, toolsFor } from "@/lib/tools";

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SERVER_INFO = { name: "shifacare-reception", version: "1.0.0" };
const actor: Actor = { userId: 0, role: "RECEPTION", channel: "mcp" };

type RpcRequest = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

function authorized(req: Request): boolean {
  const expected = process.env.MCP_TOKEN;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const ok = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function dispatch(msg: RpcRequest) {
  const tools = toolsFor("RECEPTION");
  switch (msg.method) {
    case "initialize": {
      const requested = String(msg.params?.protocolVersion ?? "");
      return ok(msg.id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "ShifaCare reception tools. Read-only: list doctors, check slots, list appointments, change history, clinic info. Dates are YYYY-MM-DD; the clinic date is set by the server.",
      });
    }
    case "ping":
      return ok(msg.id, {});
    case "tools/list":
      return ok(msg.id, {
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: z.toJSONSchema(t.schema),
          annotations: { readOnlyHint: true },
        })),
      });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const t = tools.find((x) => x.name === name);
      if (!t) return fail(msg.id, -32602, `Unknown tool: ${name}`);
      const result = await runTool(actor, t, msg.params?.arguments ?? {});
      const isError = Boolean((result as { error?: unknown })?.error);
      return ok(msg.id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], isError });
    }
    default:
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return Response.json(fail(null, -32001, "Unauthorized"), { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }
  let body: RpcRequest | RpcRequest[];
  try {
    body = await req.json();
  } catch {
    return Response.json(fail(null, -32700, "Parse error"), { status: 400 });
  }

  const batch = Array.isArray(body) ? body : [body];
  const requests = batch.filter((m) => m && m.id !== undefined && m.id !== null);
  // Only notifications (e.g. notifications/initialized) → 202 Accepted, no body.
  if (requests.length === 0) return new Response(null, { status: 202 });

  try {
    const results = await Promise.all(requests.map(dispatch));
    return Response.json(Array.isArray(body) ? results : results[0]);
  } catch (e) {
    console.error("[mcp]", e);
    return Response.json(fail(requests[0]?.id, -32603, "Internal error"), { status: 500 });
  }
}

// Stateless server: no server-initiated SSE stream and no sessions to delete.
export function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
export function DELETE() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
