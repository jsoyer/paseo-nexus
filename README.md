# Nexus — the MCP gateway for Paseo

**One MCP endpoint. Multiple Paseo daemons. Any AI assistant.**

Nexus is an independent, experimental gateway that federates existing Paseo MCP endpoints. Deploy it alongside your Paseo Hub; it talks directly to each daemon, not to an undocumented Hub API.

```mermaid
flowchart TD
  A[Grok Bot] --> N[Nexus MCP / HTTPS]
  B[OpenBot] --> N
  N --> D1[Paseo daemon A]
  N --> D2[Paseo daemon B]
  N --> D3[Paseo daemon C]
  N --> D4[Paseo daemon D]
```

## MVP

- One Streamable HTTP endpoint (`POST /mcp`) with mandatory bearer authentication.
- `nexus_list_daemons`: discovery and reachability (without exposing credentials or URLs).
- Namespaced, dynamically discovered upstream tools: e.g. `worker1__list_agents`, `worker2__get_agent_activity`.
- Exact per-daemon allowlists; read-oriented default, opt-in for agent creation and prompts.
- Parallel discovery; an unavailable daemon does not hide tools from other daemons.
- Docker Compose, health check, GitHub Actions CI and GHCR multi-architecture builds.

This is **an initial prototype**, not a production-ready security boundary. It does not yet support upstream OAuth renewal, Hub discovery, inbound OAuth, per-client ACLs, agent completion webhooks, or MCP resources/prompts. Clients must support static bearer credentials and stateless Streamable HTTP. Agent privileges on the host remain governed by Paseo and the underlying OS. Tools that can create agents can indirectly run code: isolate the execution user and repositories, even with an allowlist.

## Quick start

Requires Docker Compose (or Node.js 22.16+). Copy the configuration templates:

```sh
cp .env.example .env
cp config.example.json config.json
openssl rand -hex 32
```

Replace `NEXUS_TOKEN` in `.env` with the generated value. Set each upstream MCP bearer token in its own environment variable. Use secret injection (e.g. 1Password) in production; never commit `.env` or `config.json`.

Edit `config.json` with the actual daemon MCP endpoints and exact allowed tools. For each daemon, set a unique `id`, `url`, `tokenEnv`, and optionally `tools`. The expected native MCP route is `/mcp/agents` where supported by your installed Paseo version. A protected daemon may use a runtime-generated MCP token rather than its login password; verify how your version authenticates external clients. Nexus cannot renew an expiring or restart-rotated token automatically in this MVP. A stable authenticated upstream adapter can also be used. Do not remove authentication on a publicly reachable daemon.

HTTPS is required by default. Only for a trusted private encrypted network, `allowInsecureHttp: true` permits HTTP (this does not itself encrypt traffic). `allowUnauthenticated: true` explicitly permits a tokenless upstream on an isolated network; never expose such an upstream to the internet. Omit `tokenEnv` in that case.

```sh
docker compose up -d --build
curl -fsS http://127.0.0.1:8787/healthz
```

The published image, once the GitHub workflow succeeds, will be `ghcr.io/jsoyer/paseo-nexus:latest` (amd64/arm64). Private images require GHCR authentication. To deploy without building locally, use `docker compose pull` then `docker compose up -d --no-build`.

## Connect Grok Bot / OpenBot

Provide a TLS reverse proxy or a private network accessible to the client. The Compose port is bound to loopback by design. Do not expose a bare HTTP port. Configure the remote MCP URL and header:

- URL: `https://nexus.example.com/mcp`
- Authorization: `Bearer YOUR_NEXUS_TOKEN`

For browser clients with an Origin header, explicitly set `NEXUS_ALLOWED_ORIGINS` to a comma-separated allowlist of trusted origins (this is not CORS support). Keep the proxy's request body and rate limits enabled; do not log Authorization headers or request bodies. All clients sharing the token share the same privileges. Do not use it as multi-tenant infrastructure.

For a local test with Node:

```sh
npm install
node --env-file=.env --experimental-strip-types src/server.ts
```

Probe with an MCP client or send an initialize request:

```sh
curl -i http://127.0.0.1:8787/mcp \
  -H "Authorization: Bearer $NEXUS_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"smoke-test","version":"1"}}}'
```

## Enable development delegation

Once read-only discovery works, add `create_workspace`, `create_agent`, `send_agent_prompt`, `cancel_agent` to an individual daemon's `tools` list if appropriate. Retain the read tools. Restart Nexus after configuration changes. Nexus mirrors the schema advertised by the actual daemon instead of hard-coding tool arguments. Start with a test repository and require human review of any permission prompts. Do not automatically retry writes after timeouts: an agent may have been created despite a failed response.

Example prompt: “Use `nexus_list_daemons`, choose the appropriate daemon, inspect its workspaces and providers, create an isolated worktree, launch a coding agent, and report its progress. Do not merge without approval.”

## Development and publishing

```sh
npm install
npm run check
npm test
```

Commit the generated `package-lock.json` after the first successful install; until then the Docker build uses `npm install`. `npm run check` is a syntax check, not a full TypeScript type check. Unit tests cover configuration, routing and authorization. A live end-to-end test against your own Paseo daemon and both bot clients is required before production.

GitHub Actions runs checks and a Docker build on pushes/PRs. The publish workflow uses the GitHub token to build and push amd64/arm64 images on `main` and version tags. It assumes Actions and GHCR package writes are allowed by the repository settings.

## Roadmap

1. Validate upstream authentication on multiple actual Paseo versions; add integration tests with mock MCP servers and actual daemon smoke tests.
2. Separate client identities, scoped permissions and audit events; stable upstream credential rotation via 1Password Connect.
3. Hub discovery using supported APIs/SDK only; keep manual configuration as a fallback.
4. Agent completion events/webhooks, project-based routing and optional OAuth for external MCP clients.

References: [Paseo MCP reference](https://github.com/getpaseo/paseo/blob/main/public-docs/mcp.md), [MCP TypeScript SDK v1](https://ts.sdk.modelcontextprotocol.io/).

MIT. Unofficial project, not affiliated with Paseo.
