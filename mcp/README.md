# Student app MCP server (read-only, stdio)

An [MCP](https://modelcontextprotocol.io) stdio server that exposes three
**read-only** tools over the existing Student backend API. It contains no
write operations and no generic request tool.

| Tool | Backend endpoint | Auth on backend |
|---|---|---|
| `dashboard_stats` | `GET /api/dashboard/summary` | JWT + admin |
| `search_students` (`search`, `department`, `page`, `limit`≤50) | `GET /api/student` | JWT + admin |
| `list_departments` | `GET /api/department` | JWT |

## Design choice: live API, not direct MongoDB

The server calls the existing backend API instead of connecting to MongoDB:

- No database credentials need to exist in the MCP client config.
- Every call passes through the backend's existing `authMiddleware` +
  `requireAdmin`, so token verification and role checks stay in one place.
- Only the three hardcoded GET endpoints above are reachable; tool callers
  cannot supply a path, method or URL. Redirects are refused so the
  `Authorization` header can never be bounced to another origin, responses
  are size-capped, and sensitive fields (`password`, reset-token fields,
  …) are stripped again before returning, as defense in depth.

## Security model — tokens are mandatory

The server **refuses to start** (exit code 1, message on stderr, nothing on
stdout) unless both environment variables are set in the MCP client config.
Nothing is ever served unauthenticated: without the tokens the process exits
before the MCP transport connects, so no tool can even be listed.

| Env var | Required | Meaning |
|---|---|---|
| `STUDENT_MCP_TOKEN` | yes | Local gate secret, ≥ 32 chars. Generate with `openssl rand -hex 32`. The operator must consciously configure it before this process serves anything. |
| `STUDENT_API_TOKEN` | yes | Admin JWT for the Student backend, sent as `Authorization: Bearer …`. This is the real data-access credential; the backend verifies signature, expiry and admin role on every call. **Backend JWTs expire after 7 days**, so refresh this regularly (log in as admin and copy the token). Must differ from `STUDENT_MCP_TOKEN`. |
| `STUDENT_MCP_TOKEN_SHA256` | no | Optional pin: hex SHA-256 of `STUDENT_MCP_TOKEN`. If set and the token does not match (constant-time compare), the server refuses to start. Useful when a launcher/wrapper pins the expected token separately from the client config. Compute with `printf %s "$STUDENT_MCP_TOKEN" \| sha256sum`. |
| `STUDENT_API_BASE_URL` | no | Defaults to `https://student-backend-beryl.vercel.app`. Must be `https://` (`http://` only for localhost), with no credentials/query/fragment. |

Rules the server enforces:

- Env vars only — it never reads a `.env` file, and never prints secret
  values (errors name the variable, not its value; stdout is reserved for
  MCP JSON-RPC, diagnostics go to stderr).
- If the backend rejects the JWT (401/403, e.g. expired), tools return an
  error telling you to refresh `STUDENT_API_TOKEN`; no data is returned.
- Never commit real token values. `node_modules/` and `.env*` are
  gitignored in this folder; keep real values only in your MCP client's
  private config / secret store.

## Setup

```bash
cd student-backend/mcp
npm install
```

Then register it in your MCP client. Example (Claude Code `.mcp.json` /
Claude Desktop `claude_desktop_config.json` style) — **placeholders only,
replace with real values in your private config, never commit them**:

```json
{
  "mcpServers": {
    "student-app": {
      "command": "node",
      "args": ["/absolute/path/to/student-backend/mcp/src/server.js"],
      "env": {
        "STUDENT_MCP_TOKEN": "<generate: openssl rand -hex 32>",
        "STUDENT_API_TOKEN": "<admin JWT from logging in to the Student app; expires in 7 days>",
        "STUDENT_API_BASE_URL": "https://student-backend-beryl.vercel.app"
      }
    }
  }
}
```

## Tests

```bash
npm test
```

Covers: refusal to start with unset/short/mismatched tokens (spawned
process, exit 1, empty stdout), request building (method, bearer header,
query encoding, redirect refusal), response sanitization, handler
validation/clamping with a mock fetch, and a full stdio JSON-RPC session
(`initialize` → `tools/list` → `tools/call`) against a local mock API,
including the backend-401 auth-failure path. No real token or network
access to the live backend is needed.
