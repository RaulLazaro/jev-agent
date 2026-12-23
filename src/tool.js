import { callJev, redactSecret } from './client.js'
import { ledgerPath, loadConfig, loadCredentials, resolveSettings } from './config.js'
import { Ledger, costUsd } from './ledger.js'
import { formatAnswers, validateQuestions } from './questions.js'

export const TOOL_DESCRIPTION = [
  'Ask Jev (TypeSafe System One), a fast decision model, one or more typed questions about a block of text or structured state, and get structured judgements with probabilities.',
  'It returns judgements, not prose: every question is evaluated in parallel against the same state, so 50 questions over one state cost about the same and take about as long as one.',
  'USE THIS when you need the same kind of semantic judgement over MANY items at once - log lines, tool outputs, test failures, search results, candidate files, review comments - instead of pulling them all into your own context or spawning a subagent to read them. Also useful as a cheap second opinion or to grade options against a rubric.',
  'DO NOT USE for writing, summarising, translating or reformatting text (it cannot generate); for exact string or arithmetic work (it is not a regex engine or calculator); or for anything needing extended multi-step reasoning - decompose into atomic questions instead.',
  'Question types: {type:"noul", instructions} returns probability of yes as `noul` (0-1). {type:"choice", instructions, criteria:{label: description}} returns `choice`, `probabilities`, `confidence`. {type:"score", instructions, criteria:["low","mid","high"]} returns `score`, `probabilities`, `confidence`.',
  'Write instructions and criteria in English; `state` may be in any language. Prefer a JSON object with named fields and reference nested fields with backticked paths such as `ticket.messages[0].text`.',
  'Label items in the state (for example "### ITEM 7") and ask one atomic question per item. Read `probabilities` when `confidence` is low; a flat distribution means it is guessing.',
].join(' ')

export function normalizeState(state, maxStateChars = 40000) {
  if (state === null || state === undefined) throw new Error('`state` is required (string, object or array)')
  let chars
  if (typeof state === 'string') {
    if (state.trim().length === 0) throw new Error('`state` must be a non-empty string, object or array')
    chars = state.length
  } else if (Array.isArray(state) || (typeof state === 'object')) {
    chars = JSON.stringify(state).length
  } else {
    throw new Error('`state` must be a string, object or array')
  }
  if (chars > maxStateChars) {
    throw new Error(`state is ${chars} characters; this tool allows ${maxStateChars}. Split it into several calls.`)
  }
  return { state, chars }
}

export function formatFooter({ result, summary }) {
  const payload = result.payload ?? {}
  const usage = payload.usage ?? {}
  const inputTokens = usage.input_tokens ?? usage.inputTokens ?? 0
  const outputTokens = usage.output_tokens ?? usage.outputTokens ?? 0
  const model = payload.model ?? result.model ?? '?'
  const cost = result.costUsd
  const costText = result.billing === 'subscription'
    ? `included quota (~$${cost.toFixed(6)} list)`
    : `est. $${cost.toFixed(6)}`
  return `--- ${result.names.length} question${result.names.length === 1 ? '' : 's'} | ${inputTokens} input tokens`
    + `${outputTokens ? `, ${outputTokens} output` : ''} | model ${model} | ${result.id} (${result.billing}) | ${costText}`
    + ` | today: ${summary.calls} call${summary.calls === 1 ? '' : 's'}, ${summary.inputTokens} tokens, est. $${summary.costUsd.toFixed(6)}`
}

export async function runTool(args, options = {}) {
  const env = options.env ?? process.env
  const config = options.config ?? loadConfig(env)
  const credentials = options.credentials ?? loadCredentials(env)
  const settings = resolveSettings({ config, credentials, env })
  if (settings.error) throw new Error(settings.error)

  const { state, chars } = normalizeState(args?.state, settings.maxStateChars)

  const providerMaxQuestions = settings.limits?.maxQuestions ?? Infinity
  const maxQuestions = Math.min(settings.maxQuestions, providerMaxQuestions)
  const scope = settings.limits?.maxQuestions ? `the ${settings.id} provider` : 'this tool'
  const questions = validateQuestions(args?.questions, maxQuestions, settings.limits?.maxOptions ?? 0, scope)
  const names = Object.keys(questions)

  if (!settings.apiKey) {
    throw new Error(
      `no API key for provider "${settings.id}". Run \`jev setup --provider ${settings.id}\``
      + ` or export ${settings.provider?.env?.[0] ?? 'JEV_API_KEY'}. (${settings.keyHint})`,
    )
  }

  const ledgerFile = options.ledgerFile ?? ledgerPath(env)
  const ledger = options.ledger ?? new Ledger(ledgerFile)
  const before = ledger.summary()
  if (settings.dailyCallLimit > 0 && before.calls >= settings.dailyCallLimit) {
    throw new Error(
      `the daily call cap is reached (${before.calls}/${settings.dailyCallLimit} calls today). `
      + 'Raise dailyCallLimit in ~/.config/jev/config.json or set it to 0 to disable the cap.',
    )
  }
  if (settings.dailyTokenLimit > 0 && before.inputTokens >= settings.dailyTokenLimit) {
    throw new Error(
      `the daily token cap is reached (${before.inputTokens.toLocaleString()}/${settings.dailyTokenLimit.toLocaleString()}`
      + ' input tokens today). Raise dailyTokenLimit in ~/.config/jev/config.json or set it to 0 to disable the cap.',
    )
  }

  const started = Date.now()
  let payload
  try {
    payload = await callJev({
      url: settings.url,
      model: settings.model,
      apiKey: settings.apiKey,
      state,
      questions,
      timeoutMs: settings.timeoutMs,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
    })
  } catch (error) {
    const message = redactSecret(String(error?.message ?? error), settings.apiKey)
    ledger.append({
      ok: false,
      provider: settings.id,
      model: settings.model || 'auto',
      billing: settings.billing,
      inputTokens: 0,
      outputTokens: 0,
      usdPerMtok: settings.pricePerMtok,
      costUsd: 0,
      questions: names.length,
      chars,
      latencyMs: Date.now() - started,
      error: message.slice(0, 300),
    })
    throw new Error(message)
  }

  const usage = payload?.usage ?? {}
  const inputTokens = Number(usage.input_tokens ?? usage.inputTokens ?? 0)
  const outputTokens = Number(usage.output_tokens ?? usage.outputTokens ?? 0)
  const reportedCost = Number(usage.cost)
  const estimatedCost = costUsd(inputTokens, settings.pricePerMtok)
  const costUsdValue = Number.isFinite(reportedCost) && reportedCost > 0 ? reportedCost : estimatedCost

  const result = {
    id: settings.id,
    model: payload?.model ?? settings.model,
    billing: settings.billing,
    names,
    payload,
    usage: { inputTokens, outputTokens },
    costUsd: costUsdValue,
  }
  const record = ledger.append({
    ok: true,
    provider: settings.id,
    model: result.model,
    billing: settings.billing,
    inputTokens,
    outputTokens,
    usdPerMtok: settings.pricePerMtok,
    costUsd: costUsdValue,
    questions: names.length,
    chars,
    latencyMs: Date.now() - started,
  })
  const summary = ledger.summary()
  const answerText = formatAnswers(payload, names)
  const footer = formatFooter({ result, summary })
  const text = `${answerText}\n${footer}`

  return {
    text,
    result,
    record,
    summary,
    payload,
    settings: {
      id: settings.id,
      label: settings.label,
      billing: settings.billing,
      model: result.model,
      url: settings.url,
      keySource: settings.keySource,
      pricePerMtok: settings.pricePerMtok,
    },
  }
}
