# jev-agent

One **optional** [Jev](https://typesafe.ai) tool for coding agents and agent
managers: Claude Code, OpenCode, Orca, Codex, Cursor and any MCP-capable host.

Jev is TypeSafe's System One decision model. It does not write prose or hold a
conversation: it takes a piece of content (`state`) and a set of typed
questions (`noul` yes/no probability, `choice`, `score`), and returns structured
answers with probabilities. That makes it a cheap, fast second opinion for the
kind of judgement a coding agent has to repeat over many items: log lines, tool
outputs, failing tests, search results, candidate files, review comments.

This project exposes Jev as an **explicit tool** the agent may call when it
decides it needs one. It adds **no hooks, no automatic guardrails, no routing
and no compaction**. The user configures one provider (a subscription or
pay-as-you-go) and that configuration is shared by every agent and MCP host on
the machine.

This is a rework of the archived
[`dsh-jev-plugin`](https://github.com/RaulLazaro/dsh-jev-plugin) for the current
agent ecosystem and current Jev providers. See
[`docs/DESIGN.md`](docs/DESIGN.md) for the architecture and design decisions.

## Features

- **Bring your own billing**: OpenCode Go subscription, TypeSafe/OpenCode
  Console/OpenRouter/Vercel/Laya pay-as-you-go, or a custom System One endpoint.
- **Works across agents**: a small stdio MCP server for Claude Code, OpenCode,
  Orca, Codex, Cursor and other MCP hosts; bundled skills (the tool skill, the
  official TypeSafe skill and a community-recommended reference skill); an
  optional native OpenCode plugin; and a CLI fallback for agents with a shell.
- **Explicit and opt-in**: the agent calls the tool only when it chooses to.
- **Safe by default**: user-level config, API keys stored with mode `0600`,
  keys redacted from errors, strict question validation and daily spend caps.
- **Visible usage**: a local JSONL ledger tracks calls, tokens, latency and
  estimated list cost; `jev status` shows today's totals.
- **No runtime dependencies** in the core: Node.js 20+ and built-in `fetch`
  only. (The optional OpenCode plugin adapter uses the host's
  `@opencode-ai/plugin` package.)

## Requirements

- Node.js 20 or newer.
- An API key from one of the [supported providers](#supported-providers). If
  you already use OpenCode Go or OpenCode, `jev setup --from-opencode-auth` can
  read the key from OpenCode's local auth store.

## Installation

Install globally from GitHub (or npm once published):

```bash
npm install -g github:RaulLazaro/jev-agent
```

Or run from a checkout without installing:

```bash
git clone https://github.com/RaulLazaro/jev-agent.git
cd jev-agent
node bin/jev.js --help
```

The package provides two binaries: `jev` (CLI and `jev mcp`) and the alias
`jev-mcp` (equivalent to `jev mcp`).

## Bundled skills

Every install copies three skills into the selected agent skill directories
(`~/.claude/skills`, `~/.config/opencode/skills`, `~/.agents/skills` for Orca,
`~/.codex/skills`):

| Skill | Source | What it is for |
| --- | --- | --- |
| `jev` | This repository (MIT) | How and when to call the `jev_ask` / MCP `ask` tool: primitives, batching, state and question design, probabilities and errors |
| `typesafe-ai` | [typesafe-ai/skills](https://github.com/typesafe-ai/skills) (**official**, MIT, vendored verbatim at commit `302eea6`) | Building software and integrations with the TypeSafe System One API / Jev (contract, patterns, confidence, cookbooks) |
| `building-with-typesafe-jev` | [aaddrick/building-with-typesafe-jev](https://github.com/aaddrick/building-with-typesafe-jev) (community-recommended, MIT, vendored verbatim at commit `a46856c`) | Designing typed Jev decisions and learning from community prior art, with its full reference directory |

The two upstream skills are included unmodified, with their licences and
provenance (source, commit and SHA-256) recorded in
[`skills/README.md`](skills/README.md). Use `jev skill list` to see them,
`jev skill path <name>` to locate one and `jev skill install --skill jev` (or
another name, or a comma-separated list) to install a subset. Without `--skill`,
all bundled skills are installed.

## Quick start

### With an OpenCode Go subscription

```bash
jev setup --provider opencode-go --from-opencode-auth
jev status
jev test
```

`--from-opencode-auth` copies the key from `~/.local/share/opencode/auth.json`
(`opencode-go` → `OPENCODE_GO_API_KEY`, `opencode` → `OPENCODE_API_KEY`).
Jev usage counts against your OpenCode Go / Go Plus / Go Teams included usage.

### With TypeSafe pay-as-you-go

```bash
jev setup --provider typesafe --key-stdin
# paste the API key and press Ctrl-D
jev test
```

Alternatively use `--key-env TYPESAFE_API_KEY` (or any provider's env var), or
`--key <key>` (less safe: it can stay in shell history). `--clear-key` removes a
stored key.

### Other providers

```bash
jev setup --provider openrouter --key-env OPENROUTER_API_KEY
jev setup --provider vercel-gateway --key-env AI_GATEWAY_API_KEY
jev setup --provider laya-studio --key-env LAYA_API_KEY
jev setup --provider custom --base-url http://127.0.0.1:8080/v1/systemone --key-env JEV_API_KEY
```

Run `jev providers` to see the current list, billing mode, default model and
endpoint for every provider.

## Supported providers

| Provider id | Billing | Endpoint | Default model | Credential |
| --- | --- | --- | --- | --- |
| `opencode-go` | **subscription** (OpenCode Go / Plus / Teams included usage) | `https://opencode.ai/inference/go/systemone/v1/systemone` | `jev-1.16` | `OPENCODE_GO_API_KEY` / `OPENCODE_API_KEY` / OpenCode auth |
| `typesafe` | pay as you go | `https://api.typesafe.ai/v1/systemone` | `jev-latest` | `TYPESAFE_API_KEY` |
| `opencode-console` | pay as you go (Console credits) | `https://opencode.ai/inference/systemone/v1/systemone` | `jev-1.16` | `OPENCODE_API_KEY` / OpenCode auth |
| `openrouter` | pay as you go (OpenRouter Decisions API) | `https://openrouter.ai/api/v1/decisions` | `typesafe/jev-1.16` | `OPENROUTER_API_KEY` |
| `vercel-gateway` | pay as you go | `https://ai-gateway.vercel.sh/typesafe/v1/systemone` | `typesafe-ai/jev` | `AI_GATEWAY_API_KEY` |
| `laya-studio` | pay as you go (alternative System One model) | `https://api.laya.studio/v1/systemone` | auto | `LAYA_API_KEY` |
| `custom` | bring your own | any System One-compatible endpoint | `jev-latest` | `JEV_API_KEY` |

Provider notes:

- All providers use the same request/response shape (`POST .../v1/systemone`;
  OpenRouter's Decisions API uses the same `state`/`questions`/`answers` shape).
  The `laya-studio` provider omits `model` so its router can pick a checkpoint;
  override with `jev setup --provider laya-studio --model <id>` if needed.
- Jev list prices checked in December 2026: TypeSafe `$0.042/M` input tokens,
  output tokens free; Jev 1.16 is listed at `$0.021/M` through 2026-12-31 UTC on
  TypeSafe, OpenCode Go and OpenCode Console. `laya-studio` lists `$0.0294/M`.
  Prices change: always check the provider console. The ledger's cost is an
  estimate, not a billing record.
- `laya-studio` is a different open System One model on the same wire. It reads
  only the first 512 (English) / 1,024 (multilingual) tokens per question and
  silently truncates the rest; put decisive text first, keep choices under ~20
  options, and note that its confidence formula differs from Jev's.
- `custom` requires `--base-url` and defaults the ledger estimate to Jev's list
  price; set `--price-per-mtok` if your endpoint has a different rate.
- Keys can be entered per provider and stay stored when you switch providers;
  only the active provider is used for requests.

## Commands

```text
jev setup [--provider <id>] [--model <m>] [--base-url <url>]
          [--from-opencode-auth | --key-stdin | --key-env <VAR> | --key <key> | --clear-key]
          [--price-per-mtok N] [--timeout-ms N] [--max-state-chars N] [--max-questions N]
          [--daily-call-limit N] [--daily-token-limit N] [--no-limits]
jev status [--json]          Active provider, key source, caps and today's usage
jev test [--json]            One real round trip against the configured provider
jev ask --input <file|-> [--json]
jev ask --state <text|@file|-> --questions <json|@file> [--json]
jev providers [--json]       List providers, billing, endpoints and env vars
jev ledger [--json]          Today's and cumulative ledger totals
jev mcp                      Run the MCP stdio server
jev skill [list|path [name]|install [--skill all|name,...] [--target all|claude,opencode,orca,codex] [--symlink]]
jev paths [--json]           Show config, credentials, ledger and skill paths
jev help | version
```

Daily caps default to **500 calls** and **5,000,000 input tokens** per local
day. They are checked before a request is sent; `0` disables a cap. Use
`jev setup --daily-call-limit N --daily-token-limit N` or `--no-limits` to
change them. Exceeding a cap returns an actionable error instead of spending.

## Using it from each agent

### Claude Code (MCP + skill)

```bash
jev skill install --target claude
claude mcp add --scope user jev -- jev mcp
# or with an absolute path:
# claude mcp add --scope user jev -- node /path/to/jev-agent/bin/jev.js mcp
claude mcp list
```

The bundled skills go to `~/.claude/skills/`; the MCP server is added to
user scope in Claude Code and the tool appears as `mcp__jev__ask`. If Claude
Code reports `Not checked`, start Claude in a trusted project folder or check
the server with `claude mcp get jev`.

### OpenCode (MCP + skill, or native plugin)

Recommended (MCP, works with OpenCode v1 and v2):

```bash
jev skill install --target opencode
opencode mcp add --global jev -- jev mcp
# or: opencode mcp add --global jev -- node /path/to/jev-agent/bin/jev.js mcp
opencode mcp list   # should show: ✓ jev connected
```

The bundled skills go to `~/.config/opencode/skills/`. Depending on the
host version the tool is exposed as `jev_ask` or the `ask` tool on the `jev`
server.

Optional native plugin: `adapters/opencode/index.js` exports an OpenCode plugin
that registers `jev_ask` directly and reads the same `~/.config/jev`
configuration. Copy or link it into `~/.config/opencode/plugins/` and make
`@opencode-ai/plugin` resolvable from it (OpenCode's local plugin directory
already has it; published package installs may need it installed next to the
plugin). The native plugin adds no hooks or automatic calls.

### Orca (skill + MCP or CLI)

```bash
jev skill install --target orca     # ~/.agents/skills/{jev,typesafe-ai,building-with-typesafe-jev} (shared by Orca)
```

Orca shares global skills from `~/.agents/skills` and runs agents such as
Claude Code, OpenCode and Codex, which pick up their own global MCP
configuration (the OpenCode config above, Claude Code's user MCP config, etc.).
If you manage MCP servers inside Orca itself, add `jev` as a stdio server with
command `jev mcp`; `orca mcp list` shows servers configured on the Orca host.
As a fallback available to any agent with a shell, the CLI works with no MCP at
all:

```bash
printf '%s' '{"state":"ping","questions":{"ok":{"type":"noul","instructions":"Is the state the word ping?"}}}' | jev ask --input -
```

### Any MCP host (Codex, Cursor, etc.)

Register a stdio MCP server named `jev` whose command is `jev mcp` (or
`node /path/to/jev-agent/bin/jev.js mcp`), then install the skill with
`jev skill install --target codex` (or copy the `skills/` directories into your
agent's skills directory). The server exposes one tool, `ask`, with the schema
below.

The skill files are plain Markdown and work in any agent that reads
`SKILL.md` directories. `jev skill install --target all` copies all bundled
skills to Claude Code, OpenCode, Orca (`~/.agents/skills`) and Codex locations.

## Tool shape

The tool takes `state` and `questions`:

```jsonc
{
  "state": "### ITEM 1\n...\n\n### ITEM 2\n...",   // string, object or array
  "questions": {
    "item1_failed": { "type": "noul", "instructions": "Does ITEM 1 report a failure?" },
    "worst": {
      "type": "choice",
      "instructions": "Which item failed?",
      "criteria": { "item1": "an exception", "item2": "a passing run" }
    },
    "urgency": {
      "type": "score",
      "instructions": "How urgent is this?",
      "criteria": ["can wait", "this week", "today"]
    }
  }
}
```

Question types:

| `type` | You provide | You get back |
| --- | --- | --- |
| `noul` | `instructions` | `noul`: probability of yes, 0–1 |
| `choice` | `instructions`, `criteria: { label: description }` (≥2 options) | `choice`, `probabilities`, `confidence` |
| `score` | `instructions`, `criteria: ["low", …, "high"]` (≥2 ordered labels) | `score`, `probabilities`, `confidence` |

Output is one line per answer plus a footer with provider, model, token usage,
estimated cost/usage and today's ledger totals, for example:

```text
item1_failed: 0.98 (yes)
worst: item1 | confidence 1 | {"item1":1,"item2":0}
--- 2 questions | 372 input tokens, 71 output | model jev-1.16 | opencode-go (subscription) | included quota (~$0.000008 list) | today: 2 calls, 648 tokens, est. $0.000014
```

Validation and failure behaviour:

- `state` must be a non-empty string, object or array under `maxStateChars`.
- Questions are validated before a request: type, non-empty instructions,
  choice/score criteria shapes, question/option limits (including Laya's
  provider limits).
- `429` and `5xx`/network errors are retried with backoff and `Retry-After`
  (capped at 30 s so a long rate limit fails with a clear message instead of
  hanging the agent). Other `4xx` responses are not retried.
- The API key is redacted from error messages and ledger failure records.
- Errors are returned to the MCP client as an error tool result (`isError:
  true`), never as process stdout noise.

## Configuration reference

Configuration is stored per user, outside repositories:

| Path | Purpose |
| --- | --- |
| `~/.config/jev/config.json` | Non-secret settings (mode `0600`) |
| `~/.config/jev/credentials.json` | Per-provider API keys (mode `0600`) |
| `~/.local/state/jev/ledger.jsonl` | Append-only call ledger |

Environment overrides (useful for tests or portable setups):

| Variable | Meaning |
| --- | --- |
| `JEV_HOME` | Override the config directory (`~/.config/jev`) |
| `JEV_STATE_DIR` | Override the state directory (`~/.local/state/jev`) |
| `JEV_CONFIG_FILE` | Override the config file path |
| `JEV_CREDENTIALS_FILE` | Override the credentials file path |
| `JEV_LEDGER_FILE` | Override the ledger file path |
| `OPENCODE_AUTH_FILE` | Override OpenCode's auth store path |
| `TYPESAFE_API_KEY`, `OPENCODE_GO_API_KEY`, `OPENCODE_API_KEY`, `OPENROUTER_API_KEY`, `AI_GATEWAY_API_KEY`, `LAYA_API_KEY`, `JEV_API_KEY` | Provider key fallbacks |

`config.json` fields:

| Field | Default | Meaning |
| --- | --- | --- |
| `provider` | `typesafe` | Provider id |
| `model` | `""` | Model override; empty uses the provider default |
| `baseUrl` | `""` | Required for `custom`; ignored otherwise |
| `pricePerMtok` | `null` | Cost estimate per 1M input tokens; `null` uses the provider list price |
| `timeoutMs` | `60000` | Per-attempt request timeout |
| `maxStateChars` | `40000` | Reject larger `state` values before sending |
| `maxQuestions` | `200` | Cap on questions per request (provider limits may be lower) |
| `dailyCallLimit` | `500` | Calls per local day; `0` disables |
| `dailyTokenLimit` | `5000000` | Input tokens per local day; `0` disables |

Key resolution order: **stored key for the active provider → provider env
var(s) → OpenCode auth store** (`opencode-go` / `opencode-console` only). A
stored key always wins, so `jev setup --clear-key` or `jev setup --key-stdin`
changes it. `jev status` shows only the source (`stored`, `env:…`,
`opencode-auth`, `missing`), never the key itself.

## Privacy and security

- Nothing is sent to Jev unless the agent calls the tool, or you run
  `jev test` / `jev ask`. There are no background calls or hooks.
- Only the `state` and questions you pass are sent; no conversation history is
  attached by this project. Avoid putting secrets in `state`.
- The API key is sent only in the `Authorization` header to the configured
  provider endpoint. It is never written to config, the ledger or error text,
  and is redacted from failure records. Credentials files are mode `0600`.
- The ledger stores provider, model, token counts, estimated cost, latency and
  truncated error message; it does not store the `state` or questions.
- Provider data handling is governed by each provider's terms (TypeSafe says
  it does not train on inputs or outputs; OpenCode, OpenRouter, Vercel and Laya
  have their own policies). Check the provider you choose.
- The MCP server talks only to the configured HTTPS (or explicit custom) URL;
  it opens no listening sockets.

## Troubleshooting

- **`no API key for provider …`**: run `jev setup --provider <id>` with
  `--from-opencode-auth`, `--key-stdin` or `--key-env VAR`, then `jev status`.
- **`jev rejected the credential (401/403)`**: the selected provider does not
  match the stored key. Check `jev status`, then re-run `jev setup` for that
  provider. A stored key wins over environment variables.
- **`rate limit reached … asks to retry in …`**: the provider returned a
  `Retry-After` longer than 30 seconds; this call is not retried to avoid
  freezing the agent. Try again later.
- **`the daily call/token cap is reached`**: raise the cap via
  `jev setup --daily-call-limit N --daily-token-limit N` or disable with
  `--no-limits`; inspect usage with `jev ledger` / `jev status`.
- **Agent does not see the tool**: for MCP hosts confirm the server is
  registered (`opencode mcp list`, `claude mcp get jev`), restart the host if
  needed, and make sure the skill is installed (`jev skill install --target …`).
  For OpenCode, run `opencode mcp list` from the project where you expect it
  (global registration uses `--global`). Agents with a shell can always use
  `jev ask --input -`.
- **Claude Code says `Not checked (folder not trusted)`**: start Claude Code in
  a trusted project folder; the user-scope MCP server is already configured.
- **`the custom provider needs a base URL`**: pass `--base-url` to `jev setup
  --provider custom`; the URL must start with `http://` or `https://` and speak
  `POST .../v1/systemone`.
- **`cannot find package '@opencode-ai/plugin'`**: only affects the optional
  native OpenCode plugin adapter; use the MCP integration instead or make the
  host plugin package resolvable from the adapter directory.

## Development

```bash
npm test        # node --test: unit and integration tests, no network, no dependencies
node bin/jev.js --help
```

Layout:

- `src/` — core: `providers.js`, `config.js`, `questions.js`, `client.js`,
  `ledger.js`, `tool.js`, `mcp.js`, `cli.js`, `index.js`.
- `bin/` — `jev` and `jev-mcp` entry points.
- `adapters/opencode/` — optional native OpenCode plugin.
- `skills/` — bundled agent skills (`jev`, official `typesafe-ai`, and
  community-recommended `building-with-typesafe-jev`) with provenance in
  `skills/README.md`.
- `docs/DESIGN.md` — architecture and design decisions.
- `test/` — Node test suites.

The core has no runtime dependencies; it uses built-in `fetch` and Node
standard-library modules only. The MCP server is a small newline-delimited
JSON-RPC 2.0 implementation (stdio transport) with no SDK dependency.

## Limitations

- Only the `noul`, `choice` and `score` primitives are supported; `box`,
  images/assets, `multi_choice` and extraction values are not exposed yet.
- The tool is opt-in by design: this project does not install automatic hooks,
  guardrails, routing or compaction. If you want those, compose them separately
  around the same client/config.
- Cost in the ledger is an estimate based on published per-token rates (except
  when a provider reports a positive `usage.cost`, as OpenRouter can). It does
  not query account balances or subscription quota.
- Provider endpoints, model ids and prices change; see the provider notes above
  and check `jev providers`. `docs/DESIGN.md` records the assumptions at release
  time.

## License

MIT. See [LICENSE](LICENSE).
