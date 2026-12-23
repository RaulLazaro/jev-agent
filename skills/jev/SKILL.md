---
name: jev
description: >
  Use Jev (TypeSafe's System One decision model) as an optional tool for fast
  typed judgements: noul (yes/no probability), choice (pick one of a defined
  set) and score (ordered rubric) over a block of text or structured state.
  Use when making the same semantic judgement over many items (logs, tool
  outputs, search results, candidate files, review comments) or to rank/grade
  options. The tool is explicit and opt-in: call it only when it helps; never
  for writing, exact lookups, arithmetic, or multi-step reasoning.
---

# Using Jev

Two companion skills are bundled in this package for work on code that *calls*
Jev: the official `typesafe-ai` skill and the community-recommended
`building-with-typesafe-jev` skill. Use this `jev` skill for deciding when and
how to invoke the `jev_ask` tool, and those companion skills when designing or
reviewing a Jev integration in an application.

The Jev tool is available under one of these names depending on the host:

- OpenCode native plugin: `jev_ask`
- OpenCode / Orca / other MCP hosts: `jev_ask` or the `ask` tool from the `jev` MCP server
- Claude Code: `mcp__jev__ask`

The provider, model and billing (subscription or pay-as-you-go) are already
configured by the user via `jev setup`. Never ask the user for an API key and
never print one. If the tool reports a missing key or configuration error, tell
the user to run `jev status` / `jev setup`.

## When to use it

Jev returns **judgements with probabilities, not prose**. One request can carry
many questions about the same `state`; they run in parallel and cost roughly
the same as one question. Good fits:

- The same atomic judgement over many items: log lines, tool outputs, failing
  tests, search results, candidate files, review comments, tickets, emails.
  Batch all items into one `state` and one request instead of making many calls.
- A cheap second opinion before a consequential action, or choosing between a
  defined set of options.
- Grading or ranking options on a rubric (`score`).

Do **not** use it for:

- Writing, summarising, translating, rewriting or explaining text — it cannot
  generate text.
- Exact string, regex, counting or arithmetic work — use code or `grep`.
- Questions needing extended multi-step reasoning — split into atomic
  questions and combine the answers yourself in code/reasoning.

## Primitives

| Type | Shape | Returns |
| --- | --- | --- |
| `noul` | `{ "type": "noul", "instructions": "Is ITEM 3 an error?" }` | `noul`: probability of yes, 0–1 |
| `choice` | `{ "type": "choice", "instructions": "Which team?", "criteria": { "billing": "payment issues", "tech": "bugs" } }` | `choice`, `probabilities`, `confidence` |
| `score` | `{ "type": "score", "instructions": "How urgent?", "criteria": ["can wait", "this week", "today"] }` | `score`, `probabilities`, `confidence` |

- `choice.criteria` is an object of `label -> description` with at least 2 options.
- `score.criteria` is an ordered array of at least 2 levels, lowest to highest.
- Write instructions and criteria in English; `state` may be in any language.
- Put items in `state` under stable labels such as `### ITEM 7` and reference
  those labels in the instructions.
- A JSON object is a good `state` when there are several parts; reference fields
  with backticked paths such as `ticket.messages[0].text`.

## How to call it well

1. Gather the candidate items first (e.g. with search/read) and build one
   labelled `state`.
2. Ask one atomic question per item (or per useful dimension), all in one call.
   Do not ask one broad question about a whole document; it invites a guess.
3. Read the probabilities, not only the top answer. A flat distribution means
   it is guessing. A `noul` near 0.5 carries little information.
4. Combine the answers with your own rules/code. Treat confidence as a sorting
   signal unless the user has calibrated thresholds for their workload —
   Jev's confidence numbers are not calibrated per-domain guarantees.
5. Use a second call only when the first answer is needed to fetch evidence,
   build a new state, or decide the next options.

Example call (`jev_ask`):

```json
{
  "state": "### ITEM 1\nTypeError: x is undefined\n\n### ITEM 2\nAll 42 tests passed in 1.2s",
  "questions": {
    "item1_failed": { "type": "noul", "instructions": "Does ITEM 1 report a failure?" },
    "item2_failed": { "type": "noul", "instructions": "Does ITEM 2 report a failure?" },
    "worst": {
      "type": "choice",
      "instructions": "Which item is the failure?",
      "criteria": { "item1": "an exception", "item2": "a passing run" }
    }
  }
}
```

The answer comes back as lines with probabilities and a footer showing the
provider, model and token usage.

If the tool is not exposed in your host but you have a shell, call the CLI
(install it with `jev` on PATH, or use the absolute path from `jev paths`):

```bash
printf '%s' '{"state":"...","questions":{"q":{"type":"noul","instructions":"..."}}}' | jev ask --input -
```

The CLI reads the same `~/.config/jev` configuration and never prints the API
key.
