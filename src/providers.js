/**
 * Jev providers. Every provider speaks the same `POST .../v1/systemone`
 * contract (OpenRouter's Decisions API uses the same request/answer shape),
 * so the differences live here as data.
 */

export const PROVIDERS = {
  'opencode-go': {
    id: 'opencode-go',
    label: 'OpenCode Go (subscription)',
    url: 'https://opencode.ai/inference/go/systemone/v1/systemone',
    model: 'jev-1.16',
    env: ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY'],
    authKey: 'opencode-go',
    billing: 'subscription',
    priceForModel: (model) => (/^jev-1\.16/.test(model) ? 0.021 : 0.042),
    keyHint: 'OpenCode Console → Go subscription / API keys (OPENCODE_GO_API_KEY)',
    note: 'Uses the included usage of an OpenCode Go / Go Plus / Go Teams subscription. Jev 1.16 is listed at $0.021/M input tokens through 2026-12-31.',
  },
  typesafe: {
    id: 'typesafe',
    label: 'TypeSafe (direct)',
    url: 'https://api.typesafe.ai/v1/systemone',
    model: 'jev-latest',
    env: ['TYPESAFE_API_KEY'],
    billing: 'payg',
    priceForModel: () => 0.042,
    keyHint: 'console.typesafe.ai → API keys (TYPESAFE_API_KEY)',
    note: 'Pay as you go: $0.042 per 1M input tokens, output tokens free. Jev 1.16 is 50% off through 2026-12-31.',
  },
  'opencode-console': {
    id: 'opencode-console',
    label: 'OpenCode Console (credits)',
    url: 'https://opencode.ai/inference/systemone/v1/systemone',
    model: 'jev-1.16',
    env: ['OPENCODE_API_KEY'],
    authKey: 'opencode',
    billing: 'payg',
    priceForModel: (model) => (/^jev-1\.16/.test(model) ? 0.021 : 0.042),
    keyHint: 'OpenCode Console → Billing credits / API keys (OPENCODE_API_KEY)',
    note: 'Pay as you go against OpenCode Console credits. Jev 1.16 is listed at $0.021/M input tokens through 2026-12-31.',
  },
  'vercel-gateway': {
    id: 'vercel-gateway',
    label: 'Vercel AI Gateway',
    url: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone',
    model: 'typesafe-ai/jev',
    env: ['AI_GATEWAY_API_KEY'],
    billing: 'payg',
    priceForModel: () => 0.042,
    keyHint: 'Vercel → AI Gateway → API keys (AI_GATEWAY_API_KEY)',
    note: 'Vercel AI Gateway exposes the same TypeSafe System One endpoint; billed by Vercel.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter Decisions API',
    url: 'https://openrouter.ai/api/v1/decisions',
    model: 'typesafe/jev-1.16',
    env: ['OPENROUTER_API_KEY'],
    billing: 'payg',
    priceForModel: (model) => (/jev-1\.16|jev-latest/.test(model) ? 0.021 : 0.042),
    keyHint: 'openrouter.ai → Settings → Keys (OPENROUTER_API_KEY)',
    note: 'OpenRouter Decisions API (POST /api/v1/decisions). Billed in OpenRouter credits; usage.cost is reported by OpenRouter when present.',
  },
  'laya-studio': {
    id: 'laya-studio',
    label: 'Laya Studio',
    url: 'https://api.laya.studio/v1/systemone',
    // Empty model means omit `model`: Laya's router picks a checkpoint.
    model: '',
    env: ['LAYA_API_KEY'],
    billing: 'payg',
    priceForModel: () => 0.0294,
    limits: { maxQuestions: 32, maxOptions: 64 },
    keyHint: 'laya.studio → dashboard → API keys (LAYA_API_KEY)',
    note: 'Different open System One model on the same wire, ~30% cheaper. Reads only the first 512 (English) / 1,024 (multilingual) tokens per question and silently truncates the rest; keep choices under ~20 options.',
  },
  custom: {
    id: 'custom',
    label: 'Custom System One endpoint',
    url: '',
    model: 'jev-latest',
    env: ['JEV_API_KEY'],
    billing: 'custom',
    priceForModel: () => 0.042,
    keyHint: 'Any endpoint implementing POST /v1/systemone (JEV_API_KEY); self-hosted Laya also works here',
    note: 'Requires --base-url. Price defaults to Jev list price for the ledger estimate; override with --price-per-mtok.',
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function getProvider(id) {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : null;
}

export function pricePerMtok(provider, model) {
  if (!provider) return 0.042
  if (typeof provider.priceForModel === 'function') {
    const rate = Number(provider.priceForModel(model))
    if (Number.isFinite(rate) && rate >= 0) return rate
  }
  return 0.042
}
