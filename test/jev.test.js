import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  clearCredential,
  configPath,
  credentialsPath,
  ledgerPath,
  loadConfig,
  loadCredentials,
  readOpenCodeAuthKey,
  resolveSettings,
  saveConfig,
  saveCredential,
} from '../src/config.js'
import { Ledger, costUsd } from '../src/ledger.js'
import { formatAnswers, validateQuestions } from '../src/questions.js'
import { runTool } from '../src/tool.js'
import { handleJsonRpc, startMcpServer } from '../src/mcp.js'
import { callJev, redactSecret } from '../src/client.js'
import { PROVIDER_IDS } from '../src/providers.js'

function tempEnv(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'jev-agent-'))
  return {
    ...process.env,
    OPENCODE_GO_API_KEY: '', OPENCODE_API_KEY: '', TYPESAFE_API_KEY: '', OPENROUTER_API_KEY: '', AI_GATEWAY_API_KEY: '', LAYA_API_KEY: '', JEV_API_KEY: '',
    JEV_HOME: join(root, 'config'),
    JEV_STATE_DIR: join(root, 'state'),
    OPENCODE_AUTH_FILE: join(root, 'opencode-auth.json'),
    ...extra,
    root,
  }
}

test('provider catalogue includes subscription and payg options', () => {
  assert.ok(PROVIDER_IDS.includes('opencode-go'))
  assert.ok(PROVIDER_IDS.includes('typesafe'))
  assert.ok(PROVIDER_IDS.includes('openrouter'))
  assert.ok(PROVIDER_IDS.includes('vercel-gateway'))
  assert.ok(PROVIDER_IDS.includes('laya-studio'))
  assert.ok(PROVIDER_IDS.includes('custom'))
})

test('config and credentials are stored outside project with 0600 credentials', () => {
  const env = tempEnv()
  saveConfig({ provider: 'opencode-go', model: 'jev-1.16' }, env)
  saveCredential('opencode-go', 'secret-token-123456', env)
  assert.equal(loadConfig(env).provider, 'opencode-go')
  assert.equal(loadConfig(env).model, 'jev-1.16')
  assert.equal(loadCredentials(env).keys['opencode-go'], 'secret-token-123456')
  assert.equal(statSync(credentialsPath(env)).mode & 0o777, 0o600)
  assert.ok(configPath(env).endsWith('/config/config.json'))
  clearCredential('opencode-go', env)
  assert.equal(loadCredentials(env).keys['opencode-go'], undefined)
})

test('key precedence: stored > env > OpenCode auth store', () => {
  const env = tempEnv()
  writeFileSync(env.OPENCODE_AUTH_FILE, JSON.stringify({ 'opencode-go': { type: 'api', key: 'auth-key-12345' } }))
  assert.equal(readOpenCodeAuthKey('opencode-go', env), 'auth-key-12345')
  assert.equal(resolveSettings({ config: { provider: 'opencode-go' }, credentials: { keys: {} }, env }).apiKey, 'auth-key-12345')

  env.OPENCODE_GO_API_KEY = 'env-key-123456'
  assert.equal(resolveSettings({ config: { provider: 'opencode-go' }, credentials: { keys: {} }, env }).keySource, 'env:OPENCODE_GO_API_KEY')

  saveCredential('opencode-go', 'stored-key-1234', env)
  const res = resolveSettings({ config: { ...loadConfig(env), provider: 'opencode-go' }, credentials: loadCredentials(env), env })
  assert.equal(res.apiKey, 'stored-key-1234')
  assert.equal(res.keySource, 'stored')
  assert.equal(res.billing, 'subscription')
})

test('question validation and formatting', () => {
  const q = validateQuestions({
    ok: { type: 'noul', instructions: 'Is it ok?' },
    pick: { type: 'choice', instructions: 'Pick', criteria: { a: 'A', b: 'B' } },
    grade: { type: 'score', instructions: 'Grade', criteria: ['low', 'high'] },
  })
  assert.deepEqual(Object.keys(q), ['ok', 'pick', 'grade'])
  assert.throws(() => validateQuestions({}), /at least one question/)
  assert.throws(() => validateQuestions({ x: { type: 'choice', instructions: 'x', criteria: { a: 'A' } } }), /at least two options/)
  assert.throws(() => validateQuestions({ x: { type: 'noul', instructions: '' } }), /instructions/)
  const text = formatAnswers({ answers: { ok: { type: 'noul', noul: 0.91 }, pick: { type: 'choice', choice: 'a', confidence: 0.8, probabilities: { a: 0.8, b: 0.2 } } } }, ['ok', 'pick'])
  assert.match(text, /ok: 0\.91 \(yes\)/)
  assert.match(text, /pick: a \| confidence 0\.8/)
})

test('ledger accounts per-day and per-provider rates', () => {
  const env = tempEnv()
  const ledger = new Ledger(ledgerPath(env), { now: () => Date.parse('2026-12-23T12:00:00Z') })
  ledger.append({ ok: true, provider: 'typesafe', inputTokens: 1_000_000, usdPerMtok: 0.042, costUsd: 0.042 })
  ledger.append({ ok: true, provider: 'laya-studio', inputTokens: 1_000_000, usdPerMtok: 0.0294, costUsd: 0.0294 })
  ledger.append({ ok: false, provider: 'typesafe', inputTokens: 0, usdPerMtok: 0.042, costUsd: 0 })
  const s = ledger.summary(Date.parse('2026-12-23T13:00:00Z'))
  assert.equal(s.calls, 3)
  assert.equal(s.failures, 1)
  assert.equal(s.inputTokens, 2_000_000)
  assert.ok(Math.abs(s.costUsd - 0.0714) < 1e-9)
  assert.ok(Math.abs(costUsd(1_000_000, 0.042) - 0.042) < 1e-9)
})

test('runTool sends a typed request and records the call', async () => {
  const env = tempEnv()
  env.OPENCODE_GO_API_KEY = 'test-secret-key-123456'
  saveConfig({ provider: 'opencode-go', model: 'jev-1.16' }, env)
  let seen
  const fetchImpl = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) }
    return new Response(JSON.stringify({
      model: 'jev-1.16',
      answers: {
        failed: { type: 'noul', noul: 0.93 },
        worst: { type: 'choice', choice: 'item1', confidence: 0.88, probabilities: { item1: 0.88, item2: 0.12 } },
      },
      usage: { input_tokens: 120, output_tokens: 8 },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const out = await runTool({
    state: '### ITEM 1\nboom\n### ITEM 2\nok',
    questions: {
      failed: { type: 'noul', instructions: 'Does ITEM 1 fail?' },
      worst: { type: 'choice', instructions: 'Which item failed?', criteria: { item1: 'a failure', item2: 'ok' } },
    },
  }, { env, fetchImpl })
  assert.equal(seen.url, 'https://opencode.ai/inference/go/systemone/v1/systemone')
  assert.equal(seen.body.model, 'jev-1.16')
  assert.equal(seen.init.headers.authorization, 'Bearer test-secret-key-123456')
  assert.match(out.text, /failed: 0\.93 \(yes\)/)
  assert.match(out.text, /worst: item1/)
  assert.match(out.text, /opencode-go \(subscription\)/)
  assert.equal(out.summary.calls, 1)
  assert.equal(out.summary.inputTokens, 120)
  const ledgerLines = readFileSync(ledgerPath(env), 'utf8').trim().split('\n')
  assert.equal(ledgerLines.length, 1)
})

test('runTool rejects bad state and respects daily call cap before calling fetch', async () => {
  const env = tempEnv()
  env.OPENCODE_GO_API_KEY = 'test-secret-key-123456'
  saveConfig({ provider: 'opencode-go', dailyCallLimit: 1 }, env)
  const ledger = new Ledger(ledgerPath(env))
  ledger.append({ ok: true, provider: 'opencode-go', inputTokens: 10, usdPerMtok: 0.021, costUsd: 0.00000021 })
  let called = false
  const fetchImpl = async () => { called = true; throw new Error('should not be called') }
  await assert.rejects(
    runTool({ state: 'x', questions: { q: { type: 'noul', instructions: 'Is x?' } } }, { env, fetchImpl }),
    /daily call cap is reached/,
  )
  assert.equal(called, false)
  await assert.rejects(
    runTool({ state: '', questions: { q: { type: 'noul', instructions: 'Is x?' } } }, { env: tempEnv(), fetchImpl }),
    /non-empty/,
  )
})

test('callJev redacts the API key from errors', async () => {
  const secret = 'super-secret-key-123456'
  assert.equal(redactSecret(`oops ${secret}`, secret), 'oops [redacted]')
  const err = await callJev({
    url: 'https://example.test/v1/systemone',
    model: 'jev-1.16',
    apiKey: secret,
    state: 'x',
    questions: { ok: { type: 'noul', instructions: 'ok?' } },
    timeoutMs: 5000,
    fetchImpl: async () => new Response(`invalid key ${secret}`, { status: 401 }),
  }).catch((e) => e)
  assert.ok(err instanceof Error)
  assert.match(err.message, /rejected the credential/)
  assert.match(err.message, /\[redacted\]/)
  assert.ok(!err.message.includes(secret))
})

test('MCP handles initialize, tools/list and tools/call', async () => {
  const init = await handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
  assert.equal(init.result.serverInfo.name, 'jev')
  assert.ok(init.result.capabilities.tools)
  const list = await handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, 1)
  assert.equal(list.result.tools[0].name, 'ask')
  const call = await handleJsonRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ask', arguments: { state: 'x', questions: {} } } }, {
    runToolImpl: async () => ({ text: 'ok: 0.9 (yes)' }),
  })
  assert.equal(call.result.content[0].text, 'ok: 0.9 (yes)')
  assert.equal(call.result.isError, false)
  const bad = await handleJsonRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ask', arguments: {} } }, {
    runToolImpl: async () => { throw new Error('boom') },
  })
  assert.equal(bad.result.isError, true)
})

test('MCP stdio server responds and closes cleanly', async () => {
  const { PassThrough } = await import('node:stream')
  const input = new PassThrough()
  const output = new PassThrough()
  let text = ''
  output.on('data', (chunk) => { text += chunk })
  const done = startMcpServer({ input, output, logger: { error() {} } })
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`)
  input.end()
  await done
  assert.match(text, /"id":1,"result":\{\}/)
})
