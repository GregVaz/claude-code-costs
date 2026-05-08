# claude-code-costs

![Claude Code Costs Analyzer](banner.png)

Analyze your Claude Code conversation costs with **per-tool, per-model, per-branch attribution** and **plan-vs-API comparison**.

## Install / run

No install needed:

```bash
npx claude-code-costs
```

## What it does

Reads every JSONL conversation under `~/.claude/projects/` and produces:

- **Total spend** by day / month / hour-of-day
- **Cost per tool** (Bash, Read, Edit, Agent, WebSearch, …) — see exactly which tools eat your budget
- **Cost per model** (Opus 4.7, Sonnet 4.6, Haiku 4.5, etc.) so you can spot when Opus runs where Sonnet would do
- **Cost per git branch** — attribute spend to features/PRs
- **Cache hit ratio** — measure prompt-cache effectiveness
- **5m vs 1h cache pricing** correctly differentiated
- **Plan comparison** — see whether your $20/$100/$200 fixed plan is actually paying off vs. API equivalent

## Usage

```bash
# HTML report with charts (default)
npx claude-code-costs

# Compare against the Max 20x plan ($200/mo)
npx claude-code-costs --plan max20x

# Custom enterprise plan price
npx claude-code-costs --plan enterprise --plan-price 200 --seats 5

# Filter by date range and project
npx claude-code-costs --from 2026-04-01 --to 2026-04-30 --project buk-webapp

# Export monthly CSV for finance/expenses
npx claude-code-costs --plan max20x --format csv-monthly --output april.csv

# Tool breakdown CSV
npx claude-code-costs --format csv-tools --output tools.csv

# Raw JSON
npx claude-code-costs --format json --output report.json
```

### Available plans

| key          | label                       | monthly  |
|--------------|-----------------------------|----------|
| `api`        | API (pay-per-use)           | $0       |
| `pro`        | Claude Pro                  | $20      |
| `max5x`      | Claude Max 5x               | $100     |
| `max20x`     | Claude Max 20x              | $200     |
| `team`       | Claude for Teams (per seat) | $30/seat |
| `enterprise` | Enterprise (custom)         | use `--plan-price` |

> **Note on Enterprise.** Anthropic does not publicly list a single Enterprise SKU at $200; that price typically corresponds to **Max 20x**. If you have a negotiated Enterprise contract, pass `--plan enterprise --plan-price <usd>` and (optionally) `--seats <n>`.

## How tool attribution works

For each `assistant` turn:

- Its **output** cost is split across the `tool_use` blocks it emitted (proportional to JSON input size); leftover goes to a `_text` bucket if there's also text/thinking.
- Its **input + cache** cost is attributed back to the tools whose `tool_result` triggered the turn (those came from the *previous* assistant message).
- Turns with no tool calls accumulate under `_text` (output) and `_user_input` (input).

This means the buckets `_text` and `_user_input` represent the LLM-only portion of your spend — the rest is fairly attributed to the tools that drove the conversation.

## Architecture

```
src/
  pricing.js     — per-model pricing table (Opus/Sonnet/Haiku 4.x + legacy 3.x)
  parser.js      — streaming JSONL parser, builds attribution events
  aggregator.js  — multi-dimensional rollups (tool/model/branch/day/month/hour)
  plan.js        — fixed-plan vs API-equivalent comparison
  report.js      — dark-mode HTML report (Chart.js)
  csv.js         — finance-ready CSV exports
  cli.js         — flags + dispatch
index.js         — entry point
test/smoke.js    — dependency-free smoke tests
```

## Requirements

- Node.js 14+
- Conversations stored in `~/.claude/projects/` (override with `--dir`)

## License

MIT
