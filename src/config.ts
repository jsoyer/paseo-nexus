import { timingSafeEqual } from 'node:crypto';

export type Daemon = { id: string; url: URL; token: string; tools: Set<string> };
export const DEFAULT_READ_TOOLS = ['list_agents', 'get_agent_status', 'get_agent_activity', 'list_workspaces', 'list_providers', 'list_models', 'list_profiles'];
const validId = /^[a-z][a-z0-9_]{0,23}$/;
const validTool = /^[a-zA-Z0-9_-]{1,40}$/;

export function loadConfig(raw: unknown, env: NodeJS.ProcessEnv = process.env): Daemon[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 32) throw new Error('Configure 1–32 daemons.');
  const ids = new Set<string>();
  return raw.map((entry) => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid daemon entry.');
    const { id, url, tokenEnv, allowInsecureHttp, allowUnauthenticated, tools } = entry;
    if (typeof id !== 'string' || !validId.test(id) || id.includes('__') || ids.has(id)) throw new Error('Invalid or duplicate daemon ID.');
    ids.add(id);
    if (typeof url !== 'string') throw new Error(`Missing URL: ${id}`);
    const endpoint = new URL(url);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error(`URL must not contain credentials, query or fragment: ${id}`);
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && allowInsecureHttp === true)) throw new Error(`HTTPS required: ${id}`);
    if (tokenEnv !== undefined && (typeof tokenEnv !== 'string' || !/^[A-Z_][A-Z0-9_]*$/.test(tokenEnv))) throw new Error(`Invalid tokenEnv: ${id}`);
    const token = tokenEnv ? env[tokenEnv] : undefined;
    if (!token && (tokenEnv || allowUnauthenticated !== true)) throw new Error(`Missing upstream token: ${id}`);
    const allowed = tools ?? DEFAULT_READ_TOOLS;
    if (!Array.isArray(allowed) || !allowed.every((t) => typeof t === 'string' && validTool.test(t))) throw new Error(`Invalid tool allowlist: ${id}`);
    return { id, url: endpoint, token: token ?? '', tools: new Set<string>(allowed) };
  });
}
export function verifyBearer(header: string | undefined, token: string): boolean {
  if (!header || !token) return false;
  const actual = Buffer.from(header), expected = Buffer.from(`Bearer ${token}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function exposedName(id: string, name: string) { return `${id}__${name}`; }
export function resolveTool(daemons: Daemon[], name: string) {
  for (const daemon of daemons) {
    for (const tool of daemon.tools) {
      if (exposedName(daemon.id, tool) === name) return { daemon, tool };
    }
  }
  return undefined;
}
