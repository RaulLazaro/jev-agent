import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  clearCredential,
  configPath,
  credentialsPath,
  describeKey,
  ledgerPath,
  loadConfig,
  loadCredentials,
  opencodeAuthPath,
  readOpenCodeAuthKey,
  resolveSettings,
  saveConfig,
  saveCredential,
} from './config.js'
import { Ledger, dayKey } from './ledger.js'
import { PROVIDERS, PROVIDER_IDS, getProvider } from './providers.js'
import { runTool } from './tool.js'
import { startMcpServer } from './mcp.js'
import { VERSION } from './version.js'
const BOOLEAN_FLAGS = new Set([
  'help', 'h', 'version', 'json', 'from-opencode-auth', 'no-limits', 'clear-key', 'key-stdin',
  'symlink',
])

const SKILL_FILE = fileURLToPath(new URL('../skills/jev/SKILL.md', import.meta.url))

export function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      let name = eq >= 0 ? arg.slice(2, eq) : arg.slice(2)
      let value
      if (eq >= 0) {
        value = arg.slice(eq + 1)
      } else if (BOOLEAN_FLAGS.has(name)) {
        value = true
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        value = argv[++i]
      } else {
        value = true
      }
      if (name === 'h') name = 'help'
      flags[name] = value
    } else {
      positional.push(arg)
    }
  }
  return { positional, flags }
}

export function readStdin(stream = process.stdin) {
  return new Promise((resolve, reject) => {
    let data = ''
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => { data += chunk })
    stream.on('end', () => resolve(data))
    stream.on('error', reject)
  })
}

function readMaybeFile(value) {
  if (typeof value !== 'string') return value
  if (value === '-') return readStdin()
  if (value.startsWith('@')) return readFileSync(value.slice(1), 'utf8')
  return value
}

function parseNumberFlag(flags, name, { integer = false, min = 0 } = {}) {
  if (!(name in flags)) return undefined
  const raw = flags[name]
  if (raw === true) throw new Error(`--${name} needs a value`)
  const num = Number(raw)
  if (!Number.isFinite(num) || num < min || (integer && !Number.isInteger(num))) {
    throw new Error(`--${name} must be ${integer ? 'an integer' : 'a number'} >= ${min} (got ${JSON.stringify(raw)})`)
  }
  return num
}

function money(n) {
  const v = Number(n) || 0
  return `$${v.toFixed(6)}`
}

export function statusObject(env = process.env) {
  const config = loadConfig(env)
  const credentials = loadCredentials(env)
  const settings = resolveSettings({ config, credentials, env })
  const ledger = new Ledger(ledgerPath(env))
  const summary = ledger.summary()
  const out = {
    configFile: configPath(env),
    credentialsFile: credentialsPath(env),
    ledgerFile: ledgerPath(env),
    provider: settings.id ?? config.provider,
    providerLabel: settings.label ?? null,
    billing: settings.billing ?? null,
    model: settings.model ?? null,
    url: settings.url ?? null,
    keySource: settings.error ? 'missing' : describeKey(settings),
    keyHint: settings.keyHint ?? null,
    error: settings.error ?? null,
    limits: {
      timeoutMs: config.timeoutMs,
      maxStateChars: config.maxStateChars,
      maxQuestions: config.maxQuestions,
      dailyCallLimit: config.dailyCallLimit,
      dailyTokenLimit: config.dailyTokenLimit,
    },
    today: summary,
  }
  return out
}

function formatStatus(obj) {
  const lines = []
  lines.push(`provider   ${obj.provider}${obj.providerLabel ? ` — ${obj.providerLabel}` : ''}`)
  if (obj.error) {
    lines.push(`error      ${obj.error}`)
  } else {
    lines.push(`billing    ${obj.billing}`)
    lines.push(`model      ${obj.model || '(provider default)'}`)
    lines.push(`endpoint   ${obj.url}`)
    lines.push(`api key    ${obj.keySource}${obj.keySource === 'missing' ? ` — ${obj.keyHint || 'not configured'}` : ''}`)
  }
  const l = obj.limits
  lines.push(`caps       ${l.dailyCallLimit || 'off'} calls/day · ${l.dailyTokenLimit || 'off'} input tokens/day`)
  lines.push(`config     ${obj.configFile}`)
  lines.push(`ledger     ${obj.ledgerFile}`)
  lines.push(
    `today      ${obj.today.calls} call${obj.today.calls === 1 ? '' : 's'}`
    + `${obj.today.failures ? ` (${obj.today.failures} failed)` : ''}`
    + ` · ${obj.today.inputTokens} input tokens · est ${money(obj.today.costUsd)}`,
  )
  return lines.join('\n')
}

export function providersText() {
  const lines = []
  for (const id of PROVIDER_IDS) {
    const p = PROVIDERS[id]
    lines.push(`${id.padEnd(18)} ${p.billing.padEnd(12)} ${p.model || '(auto)'}  ${p.url || '(needs base URL)'}`)
  }
  return lines.join('\n')
}

function installSkill(flags, env = process.env) {
  if (!existsSync(SKILL_FILE)) throw new Error(`skill file not found: ${SKILL_FILE}`)
  const home = env.HOME || homedir()
  const xdgConfig = env.XDG_CONFIG_HOME || join(home, '.config')
  const targetMap = {
    claude: join(home, '.claude', 'skills', 'jev'),
    opencode: join(xdgConfig, 'opencode', 'skills', 'jev'),
    orca: join(home, '.agents', 'skills', 'jev'),
    agents: join(home, '.agents', 'skills', 'jev'),
    codex: join(home, '.codex', 'skills', 'jev'),
  }
  const rawTarget = String(flags.target || 'all')
  const targets = rawTarget === 'all' ? ['claude', 'opencode', 'orca', 'codex'] : rawTarget.split(',').map((t) => t.trim()).filter(Boolean)
  const installed = []
  for (const target of targets) {
    const dir = targetMap[target]
    if (!dir) throw new Error(`unknown skill target "${target}"; expected ${Object.keys(targetMap).join(', ')} or all`)
    mkdirSync(dir, { recursive: true })
    const dest = join(dir, 'SKILL.md')
    if (flags.symlink) {
      try { symlinkSync(SKILL_FILE, dest) } catch (error) {
        if (error?.code !== 'EEXIST') throw error
      }
    } else {
      copyFileSync(SKILL_FILE, dest)
    }
    installed.push(`${target}: ${dest}`)
  }
  return installed
}

async function cmdSetup(flags, out, env) {
  const current = loadConfig(env)
  const nextProvider = String(flags.provider || current.provider)
  const provider = getProvider(nextProvider)
  if (!provider) {
    throw new Error(`unknown provider "${nextProvider}"; expected one of ${PROVIDER_IDS.join(', ')}`)
  }
  const patch = { provider: nextProvider }
  const switching = nextProvider !== current.provider
  if (flags.model !== undefined) patch.model = String(flags.model)
  else if (switching) patch.model = ''
  if (flags['base-url'] !== undefined) patch.baseUrl = String(flags['base-url'])
  else if (switching) patch.baseUrl = ''
  if (flags['price-per-mtok'] !== undefined) patch.pricePerMtok = parseNumberFlag(flags, 'price-per-mtok', { min: 0 })
  if (flags['timeout-ms'] !== undefined) patch.timeoutMs = parseNumberFlag(flags, 'timeout-ms', { min: 1 })
  if (flags['max-state-chars'] !== undefined) patch.maxStateChars = parseNumberFlag(flags, 'max-state-chars', { integer: true, min: 1 })
  if (flags['max-questions'] !== undefined) patch.maxQuestions = parseNumberFlag(flags, 'max-questions', { integer: true, min: 1 })
  if (flags['daily-call-limit'] !== undefined) patch.dailyCallLimit = parseNumberFlag(flags, 'daily-call-limit', { integer: true, min: 0 })
  if (flags['daily-token-limit'] !== undefined) patch.dailyTokenLimit = parseNumberFlag(flags, 'daily-token-limit', { integer: true, min: 0 })
  if (flags['no-limits']) {
    patch.dailyCallLimit = 0
    patch.dailyTokenLimit = 0
  }
  if (nextProvider === 'custom') {
    const baseUrl = patch.baseUrl !== undefined ? patch.baseUrl : current.baseUrl
    if (!baseUrl) throw new Error('--base-url is required for the custom provider')
    patch.baseUrl = baseUrl
  }

  let keySaved = false
  if (flags['clear-key']) {
    clearCredential(nextProvider, env)
  } else {
    let key = null
    let source = null
    if (flags.key !== undefined) {
      if (typeof flags.key !== 'string' || !flags.key.trim()) throw new Error('--key needs a non-empty value')
      key = flags.key
      source = 'flag'
    } else if (flags['key-stdin']) {
      key = (await readStdin()).trim()
      source = 'stdin'
    } else if (flags['key-env'] !== undefined) {
      if (typeof flags['key-env'] !== 'string') throw new Error('--key-env needs an environment variable name')
      key = String(env[flags['key-env']] ?? '').trim()
      source = `env:${flags['key-env']}`
      if (!key) throw new Error(`environment variable ${flags['key-env']} is empty`)
    } else if (flags['from-opencode-auth']) {
      if (!provider.authKey) {
        throw new Error(`provider "${nextProvider}" has no OpenCode auth entry; use --key-stdin or --key-env`)
      }
      key = readOpenCodeAuthKey(nextProvider, env)
      source = `opencode auth (${provider.authKey})`
      if (!key) throw new Error(`no OpenCode auth key found for "${provider.authKey}" in ${opencodeAuthPath(env)}`)
    }
    if (key !== null) {
      if (!String(key).trim()) throw new Error('the provided API key is empty')
      saveCredential(nextProvider, key, env)
      keySaved = true
      out.write(`saved API key for ${nextProvider} (source: ${source})\n`)
    }
  }

  saveConfig(patch, env)
  const obj = statusObject(env)
  out.write(formatStatus(obj) + '\n')
  if (!keySaved && obj.keySource === 'missing') {
    out.write(`No key yet: run \`jev setup --provider ${nextProvider} --from-opencode-auth\` or \`--key-stdin\`.\n`)
  }
}

async function cmdAsk(flags, out, env) {
  let args
  if (typeof flags.input === 'string') {
    const text = await readMaybeFile(flags.input)
    args = JSON.parse(text)
  } else {
    const state = readMaybeFile(flags.state)
    const rawQuestions = readMaybeFile(flags.questions)
    if (state === undefined || rawQuestions === undefined) {
      throw new Error('use --input <file|-> with {state, questions}, or pass --state and --questions')
    }
    args = { state, questions: JSON.parse(rawQuestions) }
  }
  const started = Date.now()
  const result = await runTool(args, { env })
  if (flags.json) {
    out.write(JSON.stringify({
      text: result.text,
      model: result.result.model,
      provider: result.settings.id,
      billing: result.settings.billing,
      answers: result.payload.answers,
      usage: result.payload.usage,
      costUsd: result.result.costUsd,
      latencyMs: Date.now() - started,
      today: result.summary,
      payload: result.payload,
    }, null, 2) + '\n')
  } else {
    out.write(result.text + '\n')
  }
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const out = io.out || process.stdout
  const errOut = io.err || process.stderr
  const env = io.env || process.env
  const { positional, flags } = parseArgs(argv)
  const command = positional[0] || 'help'
  const rest = positional.slice(1)

  if (flags.version || command === 'version') {
    out.write(`jev-agent ${VERSION}\n`)
    return
  }
  if (command === 'help' || flags.help) {
    out.write(helpText())
    return
  }
  if (command === 'setup') {
    if (rest.length > 0) throw new Error(`unexpected argument: ${rest[0]}`)
    await cmdSetup(flags, out, env)
    return
  }
  if (command === 'status') {
    const obj = statusObject(env)
    if (flags.json) out.write(JSON.stringify(obj, null, 2) + '\n')
    else out.write(formatStatus(obj) + '\n')
    return
  }
  if (command === 'providers') {
    out.write(providersText() + '\n')
    return
  }
  if (command === 'ledger') {
    const ledger = new Ledger(ledgerPath(env))
    const summary = ledger.summary()
    if (flags.json) out.write(JSON.stringify(summary, null, 2) + '\n')
    else {
      out.write(
        `today (${summary.day}): ${summary.calls} call${summary.calls === 1 ? '' : 's'}`
        + `${summary.failures ? ` (${summary.failures} failed)` : ''}`
        + ` · ${summary.inputTokens} input tokens · est ${money(summary.costUsd)}\n`,
      )
      out.write(
        `total: ${summary.total.calls} call${summary.total.calls === 1 ? '' : 's'}`
        + ` · ${summary.total.inputTokens} input tokens · est ${money(summary.total.costUsd)}\n`,
      )
      out.write(`ledger: ${summary.file}\n`)
    }
    return
  }
  if (command === 'test') {
    const started = Date.now()
    const result = await runTool({
      state: 'ping',
      questions: {
        ok: { type: 'noul', instructions: 'Is the state exactly the word "ping"?' },
      },
    }, { env })
    if (flags.json) {
      out.write(JSON.stringify({
        ok: true,
        latencyMs: Date.now() - started,
        text: result.text,
        answers: result.payload.answers,
        model: result.result.model,
        provider: result.settings.id,
        billing: result.settings.billing,
        costUsd: result.result.costUsd,
        today: result.summary,
      }, null, 2) + '\n')
    } else {
      out.write(result.text + '\n')
      out.write(`live test ok in ${Date.now() - started} ms\n`)
    }
    return
  }
  if (command === 'ask') {
    await cmdAsk(flags, out, env)
    return
  }
  if (command === 'mcp') {
    await startMcpServer({ input: io.input || process.stdin, output: io.output || process.stdout })
    return
  }
  if (command === 'skill') {
    const sub = rest[0]
    if (sub === 'install') {
      const lines = installSkill(flags, env)
      out.write(lines.join('\n') + '\n')
      return
    }
    out.write(`${SKILL_FILE}\n`)
    out.write('Install it with: jev skill install --target all\n')
    return
  }
  if (command === 'paths') {
    out.write([
      `config       ${configPath(env)}`,
      `credentials  ${credentialsPath(env)}`,
      `ledger       ${ledgerPath(env)}`,
      `opencodeAuth ${opencodeAuthPath(env)}`,
      `skill        ${SKILL_FILE}`,
      `today        ${dayKey(Date.now())}`,
    ].join('\n') + '\n')
    return
  }
  errOut.write(`jev: unknown command "${command}"\n\n${helpText()}`)
  process.exitCode = 1
}

export function helpText() {
  return `jev-agent ${VERSION} — optional Jev decision tool for coding agents

Usage:
  jev setup [--provider <id>] [--model <m>] [--base-url <url>]
            [--from-opencode-auth | --key-stdin | --key-env <VAR> | --key <key> | --clear-key]
            [--daily-call-limit N] [--daily-token-limit N] [--no-limits]
  jev status [--json]          Show provider, credential source and today's usage
  jev test [--json]            Make one real test call
  jev ask --input <file|-> [--json]
  jev ask --state <text|@file|-> --questions <json|@file> [--json]
  jev providers                List supported providers
  jev ledger [--json]          Show today's and cumulative ledger totals
  jev mcp                      Run the MCP server on stdio (for Claude Code, Orca, etc.)
  jev skill [install --target all|claude,opencode,orca,codex] [--symlink]
  jev paths                    Show config, credentials, ledger and skill paths

Providers:
${providersText()}

Examples:
  jev setup --provider opencode-go --from-opencode-auth
  jev setup --provider typesafe --key-stdin
  jev setup --provider openrouter --key-env OPENROUTER_API_KEY
  jev test
`
}
