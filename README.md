# jev-agent

One **optional** [Jev](https://typesafe.ai) tool for coding agents and agent
managers: Claude Code, OpenCode, Orca, Codex, Cursor and any MCP-capable host.

Jev is TypeSafe's System One decision model: it does not write prose, it answers
typed questions (`noul` yes/no probability, `choice`, `score`) about a `state`
you give it. This project exposes it as an explicit tool that the agent may call
when it decides it needs a fast, cheap judgement — **no hooks, no automatic
guardrails, no routing or compaction**. The user configures one provider (a
subscription or pay-as-you-go) and the same configuration is shared by every
agent on the machine.

This is a rework of the archived `dsh-jev-plugin` for the current agent ecosystem
and current Jev providers.

## What it installs

- `jev` CLI: configure provider/key, test, ask from scripts, install the skill.
- `jev mcp`: a tiny zero-dependency MCP stdio server exposing one tool, `ask`
  (hosts show it as `mcp__jev__ask`, `jev_ask`, etc.).
- `skills/jev/SKILL.md`: usage guidance that works in Claude Code, OpenCode,
  Orca, Codex and other agents (install with `jev skill install`).
- `adapters/opencode`: an optional native OpenCode plugin that registers
  `jev_ask` directly (same config as the CLI).
- User-level config at `~/.config/jev/` and a spend ledger at
  `~/.local/state/jev/ledger.jsonl`.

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

All providers use the same request/response shape (`POST .../v1/systemone`; the
Laya provider omits `model` to use its router). Jev 1.16 is listed at
$0.021/M input tokens through 2026-12-31 UTC; output tokens are free.

Key resolution order: **stored plugin key → provider env var → OpenCode's local
auth store** (for `opencode-go` / `opencode-console`). Keys are stored in
`~/.config/jev/credentials.json` with mode `0600`, never in the repository and
never printed by `jev status`.

## Quick start

Requires Node.js 20+.

```bash
# from this checkout (or after `npm install -g github:RaulLazaro/jev-agent`)
node bin/jev.js setup --provider opencode-go --from-opencode-auth
node bin/jev.js status
node bin/jev.js test
```

Or with a pay-as-you-go TypeSafe key:

```bash
node bin/jev.js setup --provider typesafe --key-stdin
# paste the key and press Ctrl-D, or use --key-env TYPESAFE_API_KEY
node bin/jev.js test
```

`--from-opencode-auth` copies the key from `~/.local/share/opencode/auth.json`
(`opencode-go` → `OPENCODE_GO_API_KEY`, `opencode` → `OPENCODE_API_KEY`). For
any provider use `--key-stdin` (recommended, keeps the key out of shell history),
`--key-env VAR`, or `--key <key>`. `--clear-key` removes it.

Useful commands:

```bash
jev providers                 # list providers and billing
jev status [--json]           # active provider, key source, caps, today's usage
jev test [--json]             # one live round trip
jev ask --input request.json  # { "state": ..., "questions": ... }
jev paths                     # config, credentials, ledger and skill locations
jev skill install --target claude,opencode,orca,codex
```

Daily caps default to 500 calls and 5,000,000 input tokens (`0` disables). They
are checked before spending and can be changed with
`jev setup --daily-call-limit N --daily-token-limit N` or `--no-limits`.

## Using it from each agent

### Claude Code (MCP + skill)

```bash
jev skill install --target claude
claude mcp add --scope user jev -- jev mcp
# or with an absolute path: claude mcp add --scope user jev -- node /path/to/jev-agent/bin/jev.js mcp
claude mcp list   # should show jev connected
```

The tool appears as `mcp__jev__ask`.

### OpenCode (MCP + skill, or native plugin)

```bash
jev skill install --target opencode
opencode mcp add jev --global -- node /path/to/jev-agent/bin/jev.js mcp
```

To use the native plugin instead of MCP, copy/link
`adapters/opencode/index.js` into a plugin under `~/.config/opencode/plugins/`
(making `@opencode-ai/plugin` resolvable from it); it registers `jev_ask` and
reads the same `~/.config/jev` configuration. Both surfaces are optional; the
agent may call either only when useful.

### Orca (skill + MCP or CLI)

```bash
jev skill install --target orca     # ~/.agents/skills/jev/SKILL.md (shared by Orca)
```

Orca also reads MCP servers configured for its agents; add `jev` as an MCP
server with command `jev mcp` (stdio). As a fallback available to any agent with
a shell, the CLI works with no MCP at all:

```bash
printf '%s' '{"state":"ping","questions":{"ok":{"type":"noul","instructions":"Is the state the word ping?"}}}' | jev ask --input -
```

### Any MCP host (Codex, Cursor, etc.)

Register a stdio MCP server named `jev` whose command is `jev mcp` (or
`node /path/to/jev-agent/bin/jev.js mcp`), and install the skill with
`jev skill install --target codex` or copy `skills/jev/SKILL.md` into your
agent's skills directory.

## Tool shape

The tool takes:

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

It returns one line per answer with probabilities/confidence, plus a footer with
provider, model, tokens and estimated cost/usage. Questions are validated before
sending, never retried on 4xx, and retried with backoff on `429`/`5xx`. The API
key is redacted from every error message and ledger failure record.

## Privacy and cost

Each call is appended to `~/.local/state/jev/ledger.jsonl` (provider, model,
tokens, estimated list cost, latency, errors). `jev status` shows today's count,
tokens and estimated cost. This is an estimate, not a substitute for the
provider's billing console — especially on a subscription where Jev usage counts
against included quota.

Nothing is sent to Jev unless the agent calls the tool (or you run `jev test` /
`jev ask`). No conversation history is sent: only the `state` and questions you
explicitly pass. Avoid putting secrets in `state`; TypeSafe's terms say it does
not train on inputs or outputs, and providers have their own retention terms.

## Development

```bash
npm test        # node --test (37 tests, no network, no dependencies)
```

Layout: `src/` core (providers, config, questions, client, ledger, tool, MCP
server, CLI), `bin/` entry points, `adapters/` host plugins, `skills/` bundled
skill, `test/` node:test suites. The package has zero runtime dependencies; the
Node core uses only built-in `fetch`.

## Licence

MIT.
