# Security

`jev-agent` is a local CLI/MCP/plugin tool. It stores API keys per user with
mode `0600`, sends requests only to the configured provider endpoint, and does
not open listening sockets or run automatic hooks.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's
[security advisories](https://github.com/RaulLazaro/jev-agent/security/advisories/new)
rather than opening a public issue. Include the affected version/commit, a
reproduction, and the impact.

## Scope notes

- The optional skills under `skills/` are Markdown guidance; the upstream
  skills are vendored verbatim and keep their own licences and provenance in
  [`skills/README.md`](skills/README.md).
- The optional native OpenCode adapter imports `@opencode-ai/plugin` from the
  host; the MCP server and CLI core have no runtime dependencies.
- Never paste real API keys into `state` or issues. Test keys in the repository
  are synthetic fixtures.
