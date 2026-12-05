import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { loadConfig, verifyBearer, exposedName, resolveTool, type Daemon } from './config.ts';

const token = process.env.NEXUS_TOKEN ?? '';
if (token.length < 32) throw new Error('NEXUS_TOKEN must contain at least 32 characters.');
const daemons = loadConfig(JSON.parse(readFileSync(process.env.NEXUS_CONFIG ?? './config.json', 'utf8')));
const port = Number(process.env.PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const origins = new Set((process.env.NEXUS_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean));
const discovery: Tool = { name: 'nexus_list_daemons', description: 'List configured Paseo daemon IDs, current reachability and available Nexus tools.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } };

async function withClient<T>(daemon: Daemon, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'paseo-nexus', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(daemon.url, { requestInit: { redirect: 'error', headers: daemon.token ? { Authorization: `Bearer ${daemon.token}` } : {} } });
  try { await client.connect(transport, { timeout: 10000 }); return await fn(client); }
  finally { await client.close().catch(() => {}); }
}
async function discover(daemon: Daemon) {
  try {
    const tools = await withClient(daemon, async client => {
      const found: Tool[] = []; let cursor: string | undefined; let pages = 0;
      do {
        const result = await client.listTools(cursor ? { cursor } : {}, { timeout: 10000 });
        found.push(...result.tools.filter(t => daemon.tools.has(t.name)));
        cursor = result.nextCursor;
        if (++pages > 20) throw new Error('Too many tool pages');
      } while (cursor);
      return found.map(t => ({ ...t, name: exposedName(daemon.id, t.name), description: `[${daemon.id}] ${t.description ?? t.name}` }));
    });
    return { id: daemon.id, online: true, tools };
  } catch { return { id: daemon.id, online: false, tools: [] as Tool[] }; }
}
const textResult = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const failure = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true });
function makeMcp() {
  const server = new Server({ name: 'paseo-nexus', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [discovery, ...(await Promise.all(daemons.map(discover))).flatMap(d => d.tools)] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name === discovery.name) return textResult((await Promise.all(daemons.map(discover))).map(d => ({ id: d.id, online: d.online, tools: d.tools.map(t => t.name) })));
    const route = resolveTool(daemons, params.name);
    if (!route) return failure('Unknown or disallowed tool.');
    try { return await withClient(route.daemon, client => client.callTool({ name: route.tool, arguments: params.arguments ?? {} }, undefined, { timeout: 60000 })); }
    catch { return failure(`Tool call on ${route.daemon.id} failed. Check connectivity, credentials and daemon logs. For write operations, verify state before retrying.`); }
  });
  return server;
}
const http = createServer(async (req, res) => {
  if (req.url === '/healthz' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"status":"ok"}'); return; }
  if (req.url !== '/mcp') { res.writeHead(404).end(); return; }
  if (req.headers.origin && !origins.has(req.headers.origin)) { res.writeHead(403).end(); return; }
  if (!verifyBearer(req.headers.authorization, token)) { res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end(); return; }
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
  const server = makeMcp();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { void server.close().catch(() => {}); });
  try { await server.connect(transport); await transport.handleRequest(req, res); }
  catch { if (!res.headersSent) res.writeHead(500).end(); else if (!res.writableEnded) res.end(); }
});
http.requestTimeout = 90000;
http.listen(port, '0.0.0.0', () => console.log(`Nexus listening on ${port}; ${daemons.length} configured daemons.`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { http.close(() => process.exit(0)); setTimeout(() => process.exit(1), 10000).unref(); });
