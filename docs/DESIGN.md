# Design

`jev-agent` is a small bridge between coding agents/agent managers and Jev,
TypeSafe's System One decision model. This document explains the architecture,
the provider/billing model and the decisions behind the implementation.

## Goals

- Let an agent use Jev **when it decides it needs it**, as a normal tool.
- Configure the provider and billing once, per user, shared by every agent on
  the machine.
- Support both a **subscription** (OpenCode Go) and **pay-as-you-go** providers
  (TypeSafe, OpenCode Console, OpenRouter, Vercel AI Gateway, Laya Studio, or a
  custom System One endpoint).
- Keep secrets out of repositories and agent prompts; make spend observable and
  bounded.
- Stay small and dependency-free so it runs anywhere Node.js 20+ runs.

## Non-goals

- Replacing the coding agent's LLM with Jev. Jev does not generate prose,
  call tools or edit files.
- Automatic interception: no hooks, guardrails, routing, pruning or compaction.
  Those are separate concerns and were deliberately left out.
- Acting as a hosted proxy or reselling API keys. Every request goes directly
  from the user's machine to the configured provider.
- Exposing every System One primitive in v0.1. The core covers `noul`,
  `choice` and `score` over text/JSON states; images/assets and `box` are
  future work.

## Components

```
src/providers.js   provider catalogue: URL, default model, env vars, billing, price estimate, limits
src/config.js      user config/credentials paths, load/save, key resolution, OpenCode auth fallback
src/questions.js   strict validation of question maps and answer formatting
src/client.js      HTTP client for POST .../v1/systemone: retries, Retry-After cap, secret redaction
src/ledger.js      append-only JSONL ledger and per-day summaries/cost estimates
src/tool.js        one judgment end-to-end: validate -> caps -> call -> ledger -> formatted text
src/mcp.js         zero-dependency MCP stdio server exposing one tool: ask
src/cli.js         jev setup/status/test/ask/providers/skill/paths/mcp
src/index.js       library exports
adapters/opencode  optional native OpenCode plugin registering jev_ask
skills/jev         tool-usage skill (call jev_ask / MCP ask well)
skills/typesafe-ai official TypeSafe skill, vendored verbatim (MIT)
skills/building-with-typesafe-jev  community-recommended skill, vendored verbatim (MIT)
skills/README.md   provenance: upstream repo, commit, licence, SHA-256
```

### Request flow

1. The agent calls the tool (`jev_ask` / `mcp__jev__ask` / `ask`) or the user
   runs `jev ask` / `jev test`.
2. `runTool` loads `config.json` and `credentials.json` from the user's config
   directory (`~/.config/jev` by default).
3. The active provider is resolved to endpoint, model, credential, price rate
   and provider limits. Key precedence is stored key > provider env var(s) >
   OpenCode auth store.
4. `state` size and the question map are validated locally (strict errors name
   the offending path).
5. Today's ledger summary is read; daily call/token caps are checked before any
   request leaves the machine.
6. `callJev` sends `{ model?, state, questions }` with the bearer key. `429`
   and `5xx`/network failures retry with backoff; long `Retry-After` values
   fail fast instead of blocking the agent; `4xx` errors are not retried.
7. The call (success or failure) is appended to the ledger and the answers are
   formatted as one line per question plus a usage/cost footer.

## Providers and billing

All providers speak the same wire contract (`POST .../v1/systemone` returning
`{ model, answers, usage }`), so provider differences are data in
`src/providers.js`:

- `opencode-go` — OpenCode Go subscription endpoint; included usage, default
  model `jev-1.16`, env `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY`, OpenCode
  auth key `opencode-go`.
- `typesafe` — TypeSafe direct pay-as-you-go endpoint, default model
  `jev-latest`, env `TYPESAFE_API_KEY`.
- `opencode-console` — OpenCode Console credits endpoint, default model
  `jev-1.16`, env `OPENCODE_API_KEY`, OpenCode auth key `opencode`.
- `openrouter` — OpenRouter Decisions API (`/api/v1/decisions`), default model
  `typesafe/jev-1.16`, env `OPENROUTER_API_KEY`. Uses `usage.cost` when present.
- `vercel-gateway` — Vercel AI Gateway's System One-compatible endpoint, model
  `typesafe-ai/jev`, env `AI_GATEWAY_API_KEY`.
- `laya-studio` — alternative open System One model; omits `model` by default
  so its router picks a checkpoint; publishes lower limits (32 questions, 64
  options) and only reads the first 512/1,024 tokens per question.
- `custom` — any endpoint implementing the contract; requires `--base-url`,
  env `JEV_API_KEY`, and an optional `pricePerMtok` override for the estimate.

Billing mode is metadata (`subscription`, `payg`, `custom`) used in output
footers and ledger records. On a subscription, a call may report zero cost;
the ledger keeps a list-price estimate so usage is still visible, but the
provider console remains the source of truth for quota/charges.

Prices and model ids are recorded in the repository as of December 2026 and are
presentation/estimation data, not a billing contract. The CLI `jev providers`
prints the live table from the code.

## Key handling and configuration

- Non-secret settings: `~/.config/jev/config.json` (mode `0600`).
- Per-provider keys: `~/.config/jev/credentials.json` (mode `0600`).
- State/ledger: `~/.local/state/jev/ledger.jsonl`.
- Paths can be overridden with `JEV_HOME`, `JEV_STATE_DIR`,
  `JEV_CONFIG_FILE`, `JEV_CREDENTIALS_FILE`, `JEV_LEDGER_FILE` and
  `OPENCODE_AUTH_FILE`.

Keys are stored per provider, so switching provider does not destroy the old
key. `jev setup` validates the provider, resets model/base URL overrides when
switching provider, and accepts keys via stdin, env var, flag or OpenCode's
local auth store. `jev status` never prints a key, only its source. The HTTP
client and ledger failure path redact the active key from messages.

Why a custom config/credentials split instead of a `.env`? The tool is invoked
by agents in arbitrary working directories; user-level files make the same
provider configuration available to Claude Code, OpenCode, Orca, MCP servers
and shell commands without copying secrets into each host's config.

## Ledger and caps

Every valid call attempt is appended as one JSON object with timestamp, ok
flag, provider, model, token counts, rate, estimated cost, question count,
state size, latency and a truncated error on failure. The ledger is capped in
memory/file (last 5,000 records) and loaded lazily. Caps (`dailyCallLimit`,
`dailyTokenLimit`) are evaluated from today's local-day records before sending;
the ledger itself never blocks a call if its file cannot be written — it
degrades to memory-only rather than failing a judgment.

Cost is `input_tokens * price_per_mtok / 1e6` by default (output is free on
Jev). If a provider returns a positive `usage.cost` (OpenRouter), that value is
recorded instead.

## MCP server

`src/mcp.js` implements the stdio transport directly (newline-delimited
JSON-RPC 2.0) to keep the package dependency-free. It supports `initialize`,
`ping`, `tools/list` and `tools/call`, exposes a single tool named `ask` (hosts
prefix it as `mcp__jev__ask`, `jev_ask`, etc.) and returns tool errors as
`isError: true` content instead of crashing. A `jev_mcp` alias binary avoids
typing `jev mcp` in host configuration. Logs go to stderr only.

The tool input schema accepts `state` as string, object or array and a
`questions` object; question validation happens inside `runTool` so every
surface (MCP, OpenCode plugin, CLI) enforces the same rules.

## Surfaces and agent integration

- **MCP** is the common denominator: Claude Code, OpenCode, Orca-managed
  agents, Codex, Cursor and other MCP hosts can all register one stdio server.
- **Skills** are distributed for Claude Code, OpenCode, Orca
  (`~/.agents/skills`) and Codex; the same directories work anywhere an agent
  reads `SKILL.md`. Three are bundled:
  - `skills/jev` teaches when and how to call the tool, question design, and
    the CLI fallback;
  - `skills/typesafe-ai` is the official TypeSafe skill, vendored verbatim
    (MIT, provenance in `skills/README.md`), for building integrations with
    the TypeSafe API;
  - `skills/building-with-typesafe-jev` is a community-recommended skill by
    aaddrick, vendored verbatim with its reference directory (MIT, provenance
    in `skills/README.md`).
  `jev skill install` copies all three by default; `--skill <name,...>` selects
  a subset. Upstream files are never edited; updates are re-vendored and their
  commit and hash recorded in `skills/README.md`.
- **Native OpenCode adapter** (`adapters/opencode`) registers `jev_ask` using
  the host's plugin API. It is optional; the MCP route is the primary one and
  avoids duplicating tool definitions if both are enabled.
- **CLI fallback** (`jev ask --input -`) lets any shell-capable agent use the
  same configuration even without MCP support.

## Why "optional" instead of hooks?

The previous DSH plugin measured and documented that automatic pruning,
semantic routing and pre-execution gates did not pay for themselves: a Jev
call on every turn added latency and token cost, and several features were
worse than the status quo for mechanical tasks. The durable win was the typed
question tool the model calls deliberately, with provider/key configuration
and a spend ledger. This repository keeps that decision: explicit tool, no
hooks, plus cross-agent distribution and subscription/PAYG provider support.

Jev's probabilities are useful for ranking and sorting, but are not guaranteed
calibrated per domain. The skill and tool description tell agents to read the
full probability distribution and to validate thresholds on their own data
rather than treating `confidence` as permission to act.

## Testing

`npm test` runs `node --test` entirely offline. Tests mock `fetch`, create
isolated temporary HOME/XDG directories, and cover:

- provider catalogue and pricing metadata
- config/credentials storage, permissions and key precedence
- key extraction from OpenCode auth
- question validation and answer formatting
- HTTP client payload/response handling, retry/Retry-After behaviour and
  secret redaction
- ledger accounting and cost precedence
- tool validation, daily caps and missing-key errors
- MCP protocol handling (`initialize`, `tools/list`, `tools/call`, errors)
- CLI setup/status/skill installation (all bundled skills and subsets) and key
  non-disclosure

The CI workflow runs `node --test` on Node 22.

## Future work

- Expose additional System One primitives (`box`, images/assets,
  `multi_choice`) and optional saved question presets/templates.
- Optional native adapters for other hosts (for example a Claude Code plugin
  manifest bundling the MCP server and skill).
- Optional calibration helpers / saved thresholds per question without making
  automatic gates the default.
- Publish to npm and add installer commands for global MCP registration.
