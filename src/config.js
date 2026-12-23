/**
 * User-level configuration and credentials.
 *
 * Config and keys live outside the repository, under ~/.config/jev:
 *   config.json       non-secret settings (provider, model, limits)
 *   credentials.json  per-provider API keys, mode 0600
 *
 * The ledger lives under ~/.local/state/jev/ledger.jsonl.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { getProvider, PROVIDER_IDS, pricePerMtok } from './providers.js'

export const DEFAULTS = {
  provider: 'typesafe',
  model: '',
  baseUrl: '',
  pricePerMtok: null,
  timeoutMs: 60000,
  maxStateChars: 40000,
  maxQuestions: 200,
  dailyCallLimit: 500,
  dailyTokenLimit: 5000000,
}

export function configDir(env = process.env) {
  const explicit = String(env.JEV_HOME ?? '').trim()
  if (explicit) return explicit
  const xdg = String(env.XDG_CONFIG_HOME ?? '').trim()
  return join(xdg || join(homedir(), '.config'), 'jev')
}

export function stateDir(env = process.env) {
  const explicit = String(env.JEV_STATE_DIR ?? '').trim()
  if (explicit) return explicit
  const xdg = String(env.XDG_STATE_HOME ?? '').trim()
  return join(xdg || join(homedir(), '.local', 'state'), 'jev')
}

export function configPath(env = process.env) {
  return String(env.JEV_CONFIG_FILE ?? '').trim() || join(configDir(env), 'config.json')
}

export function credentialsPath(env = process.env) {
  return String(env.JEV_CREDENTIALS_FILE ?? '').trim() || join(configDir(env), 'credentials.json')
}

export function ledgerPath(env = process.env) {
  return String(env.JEV_LEDGER_FILE ?? '').trim() || join(stateDir(env), 'ledger.jsonl')
}

export function opencodeAuthPath(env = process.env) {
  const explicit = String(env.OPENCODE_AUTH_FILE ?? '').trim()
  if (explicit) return explicit
  const data = String(env.XDG_DATA_HOME ?? '').trim() || join(homedir(), '.local', 'share')
  return join(data, 'opencode', 'auth.json')
}

function readJson(file) {
  try {
    const text = readFileSync(file, 'utf8')
    const value = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function writePrivateJson(file, value) {
  const dir = file.slice(0, Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')))
  if (dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    try { chmodSync(dir, 0o700) } catch {}
  }
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  try { chmodSync(file, 0o600) } catch {}
}

export function loadConfig(env = process.env) {
  const parsed = readJson(configPath(env))
  const cfg = { ...DEFAULTS }
  if (typeof parsed.provider === 'string' && getProvider(parsed.provider)) cfg.provider = parsed.provider
  if (typeof parsed.model === 'string') cfg.model = parsed.model
  if (typeof parsed.baseUrl === 'string') cfg.baseUrl = parsed.baseUrl
  if (parsed.pricePerMtok !== undefined && parsed.pricePerMtok !== null) cfg.pricePerMtok = Number(parsed.pricePerMtok)
  for (const key of ['timeoutMs', 'maxStateChars', 'maxQuestions', 'dailyCallLimit', 'dailyTokenLimit']) {
    if (parsed[key] !== undefined && Number.isFinite(Number(parsed[key]))) cfg[key] = Number(parsed[key])
  }
  return cfg
}

export function saveConfig(patch, env = process.env) {
  const current = loadConfig(env)
  const next = { ...current, ...patch }
  writePrivateJson(configPath(env), next)
  return next
}

export function loadCredentials(env = process.env) {
  const parsed = readJson(credentialsPath(env))
  const keys = parsed.keys !== null && typeof parsed.keys === 'object' && !Array.isArray(parsed.keys)
    ? parsed.keys
    : {}
  return { keys: { ...keys } }
}

export function saveCredential(providerId, key, env = process.env) {
  const creds = loadCredentials(env)
  creds.keys[providerId] = String(key ?? '').trim()
  writePrivateJson(credentialsPath(env), creds)
  return creds
}

export function clearCredential(providerId, env = process.env) {
  const creds = loadCredentials(env)
  delete creds.keys[providerId]
  writePrivateJson(credentialsPath(env), creds)
  return creds
}

/** Read an API key from OpenCode's own auth store without printing it. */
export function readOpenCodeAuthKey(providerId, env = process.env) {
  const provider = getProvider(providerId)
  const authKey = provider?.authKey
  if (!authKey) return null
  const auth = readJson(opencodeAuthPath(env))
  const entry = auth[authKey]
  if (!entry || typeof entry !== 'object') return null
  const key = typeof entry.key === 'string' ? entry.key.trim() : ''
  return key.length > 0 ? key : null
}

/**
 * Resolve the active provider, endpoint, model and credential.
 * Key precedence: stored plugin key > provider env var(s) > OpenCode auth store.
 * Never returns the key in a printable description except as `apiKey` for the request.
 */
export function resolveSettings({ config = loadConfig(), credentials = loadCredentials(), env = process.env, providerId } = {}) {
  const id = providerId || config.provider || DEFAULTS.provider
  const provider = getProvider(id)
  if (!provider) {
    return {
      error: `unknown provider "${id}"; expected one of ${PROVIDER_IDS.join(', ')}`,
    }
  }
  const isCustom = id === 'custom'
  const baseUrl = isCustom ? String(config.baseUrl ?? '').trim() : provider.url
  if (!baseUrl) {
    return { error: 'the custom provider needs a base URL (jev setup --provider custom --base-url https://...)' }
  }
  if (!/^https?:\/\//.test(baseUrl)) {
    return { error: `base URL must start with http:// or https:// (got "${baseUrl}")` }
  }
  const model = isCustom || !provider.model
    ? (String(config.model ?? '').trim() || provider.model)
    : (String(config.model ?? '').trim() || provider.model)

  let apiKey = ''
  let keySource = 'missing'
  const stored = credentials?.keys?.[id]
  if (typeof stored === 'string' && stored.trim().length > 0) {
    apiKey = stored.trim()
    keySource = 'stored'
  } else {
    for (const envName of provider.env ?? []) {
      const v = String(env?.[envName] ?? '').trim()
      if (v.length > 0) {
        apiKey = v
        keySource = `env:${envName}`
        break
      }
    }
    if (!apiKey) {
      const auth = readOpenCodeAuthKey(id, env)
      if (auth) {
        apiKey = auth
        keySource = 'opencode-auth'
      }
    }
  }

  const configuredPrice = Number(config.pricePerMtok)
  const rate = Number.isFinite(configuredPrice) && configuredPrice >= 0 && config.pricePerMtok !== null
    ? configuredPrice
    : pricePerMtok(provider, model)

  return {
    id,
    provider,
    label: provider.label,
    url: baseUrl,
    model,
    apiKey,
    keySource,
    billing: provider.billing,
    pricePerMtok: rate,
    limits: provider.limits ?? null,
    timeoutMs: Number(config.timeoutMs) || DEFAULTS.timeoutMs,
    maxStateChars: Number(config.maxStateChars) || DEFAULTS.maxStateChars,
    maxQuestions: Number(config.maxQuestions) || DEFAULTS.maxQuestions,
    dailyCallLimit: Number(config.dailyCallLimit) || 0,
    dailyTokenLimit: Number(config.dailyTokenLimit) || 0,
    note: provider.note,
    keyHint: provider.keyHint,
  }
}

export function describeKey(settings) {
  return settings.keySource === 'missing' ? 'missing' : settings.keySource
}
