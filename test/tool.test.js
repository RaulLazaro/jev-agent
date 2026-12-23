import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runTool } from '../src/tool.js'

function toolEnv(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jev-tool-'))
  return {
    env: {
      HOME: dir,
      XDG_CONFIG_HOME: join(dir, 'config'),
      XDG_STATE_HOME: join(dir, 'state'),
      XDG_DATA_HOME: join(dir, 'data'),
      ...extra,
    },
  }
}

function okFetch() {
  return async (_url, init) => {
    const body = JSON.parse(init.body)
    const first = Object.keys(body.questions)[0]
    return new Response(JSON.stringify({
      model: body.model || 'jev-test',
      answers: { [first]: { type: 'noul', noul: 0.92 } },
      usage: { input_tokens: 120, output_tokens: 8 },
    }), { status: 200 })
  }
}

test('runs a judgment, records the ledger and prints the footer', async () => {
  const { env } = toolEnv()
  const out = await runTool({
    state: { text: 'All tests passed' },
    questions: { passed: { type: 'noul', instructions: 'Did all tests pass?' } },
  }, {
    env,
    config: { provider: 'opencode-go', model: 'jev-1.16', dailyCallLimit: 10, dailyTokenLimit: 10000, timeoutMs: 1000 },
    credentials: { keys: { 'opencode-go': 'secret-key-1234' } },
    fetchImpl: okFetch(),
  })
  assert.match(out.text, /passed: 0\.92 \(yes\)/)
  assert.match(out.text, /opencode-go \(subscription\)/)
  assert.match(out.text, /included quota/)
  assert.equal(out.summary.calls, 1)
  assert.equal(out.summary.inputTokens, 120)
  assert.ok(out.summary.costUsd > 0)
})

test('supports payg provider and reports estimate', async () => {
  const { env } = toolEnv({ TYPE_SAFE_API_KEY: '' })
  const out = await runTool({
    state: 'x',
    questions: { q: { type: 'noul', instructions: 'x' } },
  }, {
    env,
    config: { provider: 'typesafe', model: '', dailyCallLimit: 10, dailyTokenLimit: 10000, timeoutMs: 1000 },
    credentials: { keys: { typesafe: 'secret-key-1234' } },
    fetchImpl: okFetch(),
  })
  assert.match(out.text, /typesafe \(payg\)/)
  assert.match(out.text, /est\. \$/)
})

test('uses provider limits for Laya Studio', async () => {
  const many = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`q${i}`, { type: 'noul', instructions: 'x' }]))
  await assert.rejects(
    runTool({ state: 'x', questions: many }, {
      env: toolEnv().env,
      config: { provider: 'laya-studio', model: '' },
      credentials: { keys: { 'laya-studio': 'secret-key-1234' } },
      fetchImpl: okFetch(),
    }),
    /the laya-studio provider allows 32/,
  )
})

test('enforces daily call cap before calling', async () => {
  const { env } = toolEnv()
  let called = false
  await assert.rejects(
    runTool({ state: 'x', questions: { q: { type: 'noul', instructions: 'x' } } }, {
      env,
      config: { provider: 'opencode-go', dailyCallLimit: 1, dailyTokenLimit: 0 },
      credentials: { keys: { 'opencode-go': 'secret-key-1234' } },
      fetchImpl: async () => { called = true; return new Response('{}') },
      ledger: {
        summary: () => ({ calls: 1, failures: 0, inputTokens: 0, costUsd: 0 }),
        append: () => ({ t: Date.now() }),
      },
    }),
    /daily call cap is reached/,
  )
  assert.equal(called, false)
})

test('missing key gives an actionable error', async () => {
  await assert.rejects(
    runTool({ state: 'x', questions: { q: { type: 'noul', instructions: 'x' } } }, {
      env: toolEnv().env,
      config: { provider: 'typesafe' },
      credentials: { keys: {} },
      fetchImpl: okFetch(),
    }),
    /no API key for provider "typesafe".*jev setup/,
  )
})

test('rejects empty or oversized state', async () => {
  const base = {
    env: toolEnv().env,
    config: { provider: 'opencode-go', maxStateChars: 5, dailyCallLimit: 0, dailyTokenLimit: 0 },
    credentials: { keys: { 'opencode-go': 'secret-key-1234' } },
    fetchImpl: okFetch(),
  }
  await assert.rejects(runTool({ state: '', questions: { q: { type: 'noul', instructions: 'x' } } }, base), /non-empty/)
  await assert.rejects(runTool({ state: '123456', questions: { q: { type: 'noul', instructions: 'x' } } }, base), /allows 5/)
})
