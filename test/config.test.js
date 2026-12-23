import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PROVIDER_IDS, getProvider, pricePerMtok } from '../src/providers.js'
import {
  clearCredential,
  describeKey,
  loadConfig,
  loadCredentials,
  readOpenCodeAuthKey,
  resolveSettings,
  saveConfig,
  saveCredential,
} from '../src/config.js'

function tempEnv(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jev-test-'))
  return {
    ...process.env,
    OPENCODE_GO_API_KEY: '', OPENCODE_API_KEY: '', TYPESAFE_API_KEY: '', OPENROUTER_API_KEY: '', AI_GATEWAY_API_KEY: '', LAYA_API_KEY: '', JEV_API_KEY: '',
    HOME: dir,
    XDG_CONFIG_HOME: join(dir, 'config'),
    XDG_STATE_HOME: join(dir, 'state'),
    XDG_DATA_HOME: join(dir, 'data'),
    ...extra,
  }
}

test('catalog contains the main subscription and payg providers', () => {
  for (const id of ['opencode-go', 'typesafe', 'opencode-console', 'openrouter', 'vercel-gateway', 'laya-studio', 'custom']) {
    assert.ok(PROVIDER_IDS.includes(id), `missing ${id}`)
  }
  assert.equal(getProvider('opencode-go').billing, 'subscription')
  assert.equal(getProvider('typesafe').billing, 'payg')
  assert.equal(pricePerMtok(getProvider('opencode-go'), 'jev-1.16'), 0.021)
  assert.equal(pricePerMtok(getProvider('opencode-go'), 'jev-1.14'), 0.042)
})

test('config and credentials are stored per user and per provider', () => {
  const env = tempEnv()
  saveConfig({ provider: 'opencode-go', model: 'jev-1.16' }, env)
  saveCredential('opencode-go', 'key-one', env)
  saveCredential('typesafe', 'key-two', env)
  assert.equal(loadConfig(env).provider, 'opencode-go')
  assert.equal(loadCredentials(env).keys['opencode-go'], 'key-one')
  clearCredential('typesafe', env)
  assert.equal(loadCredentials(env).keys.typesafe, undefined)
})

test('key precedence: stored > env > OpenCode auth', () => {
  const env = tempEnv({ OPENCODE_GO_API_KEY: 'env-key-123' })
  const config = { ...loadConfig(env), provider: 'opencode-go', model: 'jev-1.16' }

  let s = resolveSettings({ config, credentials: { keys: {} }, env })
  assert.equal(s.apiKey, 'env-key-123')
  assert.equal(s.keySource, 'env:OPENCODE_GO_API_KEY')

  const authFile = join(env.XDG_DATA_HOME, 'opencode', 'auth.json')
  mkdirSync(join(env.XDG_DATA_HOME, 'opencode'), { recursive: true })
  writeFileSync(authFile, JSON.stringify({ 'opencode-go': { type: 'api', key: 'auth-key-456' } }))
  assert.equal(readOpenCodeAuthKey('opencode-go', env), 'auth-key-456')

  s = resolveSettings({ config, credentials: { keys: {} }, env: { ...env, OPENCODE_GO_API_KEY: '' } })
  assert.equal(s.apiKey, 'auth-key-456')
  assert.equal(s.keySource, 'opencode-auth')

  s = resolveSettings({ config, credentials: { keys: { 'opencode-go': 'stored-key-789' } }, env })
  assert.equal(s.apiKey, 'stored-key-789')
  assert.equal(s.keySource, 'stored')
  assert.equal(describeKey(s), 'stored')
})

test('custom provider needs a valid base URL', () => {
  const env = tempEnv()
  const base = { ...loadConfig(env), provider: 'custom', baseUrl: '' }
  assert.match(resolveSettings({ config: base, credentials: { keys: {} }, env }).error, /base URL/)
  const ok = resolveSettings({
    config: { ...base, baseUrl: 'http://127.0.0.1:8080/v1/systemone' },
    credentials: { keys: { custom: 'x' } },
    env,
  })
  assert.equal(ok.url, 'http://127.0.0.1:8080/v1/systemone')
})
