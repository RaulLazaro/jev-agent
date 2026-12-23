import test from 'node:test'
import assert from 'node:assert/strict'
import { callJev, redactSecret } from '../src/client.js'
import { Ledger, costUsd, dayKey } from '../src/ledger.js'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('redacts secrets from messages', () => {
  assert.equal(redactSecret('bad key super-secret-key here', 'super-secret-key'), 'bad key [redacted] here')
  assert.equal(redactSecret('short', 'abc'), 'short')
})

test('posts the System One body and returns parsed JSON', async () => {
  let seen
  const payload = await callJev({
    url: 'https://example.test/v1/systemone',
    model: 'jev-1.16',
    apiKey: 'secret-key-1234',
    state: 'hello',
    questions: { ok: { type: 'noul', instructions: 'Is it hello?' } },
    fetchImpl: async (url, init) => {
      seen = { url, init, body: JSON.parse(init.body) }
      return new Response(JSON.stringify({
        model: 'jev-1.16',
        answers: { ok: { type: 'noul', noul: 0.9 } },
        usage: { input_tokens: 10, output_tokens: 2 },
      }), { status: 200 })
    },
  })
  assert.equal(seen.url, 'https://example.test/v1/systemone')
  assert.equal(seen.init.headers.authorization, 'Bearer secret-key-1234')
  assert.deepEqual(seen.body, {
    model: 'jev-1.16',
    state: 'hello',
    questions: { ok: { type: 'noul', instructions: 'Is it hello?' } },
  })
  assert.equal(payload.answers.ok.noul, 0.9)
})

test('omits model when empty (Laya auto-routing)', async () => {
  let body
  await callJev({
    url: 'https://example.test/v1/systemone',
    model: '',
    apiKey: 'secret-key-1234',
    state: 'x',
    questions: { q: { type: 'noul', instructions: 'x' } },
    fetchImpl: async (_url, init) => {
      body = JSON.parse(init.body)
      return new Response(JSON.stringify({ model: 'laya', answers: {}, usage: {} }), { status: 200 })
    },
  })
  assert.equal('model' in body, false)
})

test('reports credential errors without leaking the key', async () => {
  await assert.rejects(
    callJev({
      url: 'https://example.test/v1/systemone',
      model: 'jev-1.16',
      apiKey: 'super-secret-key',
      state: 'x',
      questions: { q: { type: 'noul', instructions: 'x' } },
      fetchImpl: async () => new Response('bad key super-secret-key', { status: 401 }),
    }),
    (err) => /rejected the credential/.test(err.message) && !err.message.includes('super-secret-key'),
  )
})

test('does not retry a retry-after longer than the cap', async () => {
  let calls = 0
  await assert.rejects(
    callJev({
      url: 'https://example.test/v1/systemone',
      model: 'jev-1.16',
      apiKey: 'secret-key-1234',
      state: 'x',
      questions: { q: { type: 'noul', instructions: 'x' } },
      fetchImpl: async () => {
        calls++
        return new Response('slow down', { status: 429, headers: { 'retry-after': '3600' } })
      },
    }),
    /not retried/,
  )
  assert.equal(calls, 1)
})

test('ledger accounts per day and prefers explicit cost', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jev-ledger-'))
  const file = join(dir, 'ledger.jsonl')
  let now = Date.parse('2026-12-23T10:00:00Z')
  const ledger = new Ledger(file, { now: () => now })
  ledger.append({ ok: true, inputTokens: 1000, usdPerMtok: 0.042 })
  ledger.append({ ok: true, inputTokens: 1000, usdPerMtok: 0.021, costUsd: 0.0005 })
  ledger.append({ ok: false, inputTokens: 0, usdPerMtok: 0.021 })
  let s = ledger.summary()
  assert.equal(s.calls, 3)
  assert.equal(s.failures, 1)
  assert.equal(s.inputTokens, 2000)
  assert.ok(Math.abs(s.costUsd - (costUsd(1000, 0.042) + 0.0005)) < 1e-12)
  now += 24 * 3600 * 1000
  s = ledger.summary()
  assert.equal(s.calls, 0)
  assert.equal(dayKey(now), '2026-12-24')
})
