# Bundled skills

`jev-agent` ships three installable skills. `jev` is maintained in this
repository; the other two are unmodified upstream skills included so coding
agents have the official TypeSafe guidance and a widely recommended community
reference available offline.

## `jev` (this repository)

- Path: [`skills/jev/SKILL.md`](jev/SKILL.md)
- License: MIT (same as this repository)
- Purpose: how and when to call the `jev_ask` / MCP `ask` tool: primitives,
  batching, state/question design, probabilities and error handling.

## `typesafe-ai` (official TypeSafe skill, vendored verbatim)

- Path: [`skills/typesafe-ai/SKILL.md`](typesafe-ai/SKILL.md)
- Upstream: <https://github.com/typesafe-ai/skills>
- Upstream path: `skills/typesafe-ai/SKILL.md`
- Upstream commit: `302eea662c54bca6730873fe245bec1d69ebc23d`
- Upstream licence: MIT (copyright TypeSafe AI; see [`typesafe-ai/LICENSE`](typesafe-ai/LICENSE))
- SHA-256 of `SKILL.md`: `d1513cb2e0f72f58c11ac004ce99fd828fce8668a741b6a274247201e57db724`
- Purpose: official guidance for building software and integrations with the
  TypeSafe System One API / Jev (API contract, primitives, patterns, confidence,
  cookbooks, SDK usage).

## `building-with-typesafe-jev` (community, vendored verbatim)

- Path: [`skills/building-with-typesafe-jev/SKILL.md`](building-with-typesafe-jev/SKILL.md)
- Upstream: <https://github.com/aaddrick/building-with-typesafe-jev>
- Upstream path: `skills/building-with-typesafe-jev/` (the whole directory is
  included, with its `api-reference.md`, `patterns.md`, `agents/` and
  `prior-art/` references)
- Upstream commit: `a46856c9fbc890653891e25f85ee2f16e1d9b513`
- Upstream licence: MIT (copyright aaddrick; see
  [`building-with-typesafe-jev/LICENSE`](building-with-typesafe-jev/LICENSE))
- SHA-256 of `SKILL.md`: `ef903996215da4689c1bc49494aa30bc2562b304045a346b08d3c11ca8a39167`
- Purpose: community-recommended skill teaching coding agents to design typed
  Jev decisions, use calibrated confidence, and draw on patterns from community
  projects.

## Installing

```bash
jev skill list                         # show bundled skills and paths
jev skill path typesafe-ai             # print one skill path
jev skill install --target claude      # copy all bundled skills to Claude Code
jev skill install --target all         # claude, opencode, orca, codex
jev skill install --target opencode --skill jev
jev skill install --target orca --symlink
```

`--skill` accepts `all` (default) or a comma-separated list of skill names.
Upstream directories are installed unmodified; updates should be re-vendored
from the upstream repositories and recorded here with the new commit and hash.
