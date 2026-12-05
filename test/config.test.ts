import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, verifyBearer, resolveTool } from '../src/config.ts';
const base = { id: 'worker1', url: 'https://worker1.example.com/mcp/agents', tokenEnv: 'UPSTREAM_TOKEN' };
const env = { UPSTREAM_TOKEN: 'example' };
test('safe default tool allowlist', () => {
  const d = loadConfig([base], env);
  assert.equal(resolveTool(d, 'worker1__list_agents')?.tool, 'list_agents');
  assert.equal(resolveTool(d, 'worker1__create_agent'), undefined);
});
test('explicit write allowance and routing', () => {
  const d = loadConfig([{ ...base, tools: ['create_agent'] }, { ...base, id: 'worker2', tools: ['list_agents'] }], env);
  assert.equal(resolveTool(d, 'worker1__create_agent')?.daemon.id, 'worker1');
  assert.equal(resolveTool(d, 'worker2__create_agent'), undefined);
});
test('reject missing credentials, duplicate ids and insecure URLs', () => {
  assert.throws(() => loadConfig([base], {}));
  assert.throws(() => loadConfig([base, base], env));
  assert.throws(() => loadConfig([{ ...base, url: 'http://worker1/mcp' }], env));
  assert.throws(() => loadConfig([{ ...base, url: 'https://worker1/mcp?token=secret' }], env));
});
test('bearer check', () => {
  assert.equal(verifyBearer('Bearer example', 'example'), true);
  assert.equal(verifyBearer('Bearer examp1e', 'example'), false);
  assert.equal(verifyBearer(undefined, 'example'), false);
});
