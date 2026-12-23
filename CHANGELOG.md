# Changelog

## 0.1.0 — 2026-12-23

Initial release.

- Optional Jev tool for coding agents: zero-dependency MCP stdio server
  (`jev mcp` / `jev-mcp`) exposing one tool (`ask`), CLI (`jev`), bundled
  agent skills and optional native OpenCode plugin adapter.
- Bundled skills: `jev` (tool usage), `typesafe-ai` (official TypeSafe skill,
  vendored verbatim, MIT) and `building-with-typesafe-jev` (community-
  recommended skill by aaddrick, vendored verbatim with references, MIT), with
  provenance in `skills/README.md`; `jev skill list|path|install` supports
  selecting all or a subset and copying or symlinking to Claude Code,
  OpenCode, Orca and Codex skill directories.
- Providers: OpenCode Go (subscription), TypeSafe, OpenCode Console,
  OpenRouter Decisions API, Vercel AI Gateway, Laya Studio and custom System
  One-compatible endpoints.
- User-level config/credentials (`~/.config/jev/`) with mode `0600`, key
  precedence (stored > env > OpenCode auth), per-provider keys and `jev setup`.
- Daily call/token caps, local JSONL ledger with cost estimates and latency,
  strict question validation, retries with `Retry-After` cap, secret
  redaction in errors and ledger records.
- Documentation: README, `docs/DESIGN.md`, usage skill and `CHANGELOG.md`.
- 38 offline `node --test` tests and GitHub Actions CI workflow.
