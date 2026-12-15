# ShifaCare MCP server (reception)

Endpoint: `https://shifacares.vercel.app/api/mcp`
Transport: MCP **Streamable HTTP** (stateless, JSON responses)
Auth: `Authorization: Bearer <MCP_TOKEN>` (from Vercel env / `.env.local`)

## Tools (read-only)
| Tool | What it does |
|---|---|
| `list_doctors` | Doctors, speciality, days, hours |
| `check_slot` | Is a doctor free at a date/time? If not: reason + nearest alternatives |
| `get_available_slots` | Free slots for a doctor on a date |
| `list_appointments` | All appointments, filter by doctor/date |
| `get_change_history` | Recent bookings, reschedules and cancellations |
| `search_clinic_info` | RAG over clinic info (fees, location, policies) |

There are deliberately **no write tools**: they share the patient chat's tool registry, validation and audit log (channel `mcp`).

## Option A: MCP Inspector (best for the demo video)
```bash
npx @modelcontextprotocol/inspector
```
In the UI choose **Transport: Streamable HTTP**, set the URL above, add the header `Authorization` = `Bearer <MCP_TOKEN>`, then **Connect → Tools → List Tools** and run `list_appointments` with `{"doctorId": 2}`.

## Option B: Claude Desktop (via mcp-remote)
`claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "shifacare-reception": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://shifacares.vercel.app/api/mcp", "--header", "Authorization:${AUTH}"],
      "env": { "AUTH": "Bearer <MCP_TOKEN>" }
    }
  }
}
```
Restart Claude Desktop, then ask: *"Who is booked with Dr. Kashif on Wednesday 16 December?"*

## Quick curl test
```bash
curl -s -X POST https://shifacares.vercel.app/api/mcp \
  -H "Authorization: Bearer $MCP_TOKEN" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
