'use strict';

// Tiny dependency-free smoke test. Run with `npm test`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const { costBreakdown, pricingFor } = require('../src/pricing');
const { parseConversation } = require('../src/parser');
const { aggregate } = require('../src/aggregator');
const { compareAgainstPlan } = require('../src/plan');

(async function run() {
  // 1. Pricing fallback
  assert.ok(pricingFor('claude-opus-4-7').output > pricingFor('claude-haiku-4-5').output,
    'opus output should cost more than haiku');
  assert.ok(pricingFor('claude-sonnet-9000-experimental').output === pricingFor('claude-sonnet-4-6').output,
    'unknown sonnet falls back to sonnet 4.6');

  // 2. Cost breakdown — 1h cache priced higher than 5m
  const usage = {
    input_tokens: 100,
    output_tokens: 50,
    cache_read_input_tokens: 1000,
    cache_creation_input_tokens: 500,
    cache_creation: { ephemeral_5m_input_tokens: 300, ephemeral_1h_input_tokens: 200 }
  };
  const cb = costBreakdown(usage, 'claude-opus-4-7');
  assert.ok(cb.cache1hCost > 0 && cb.cache5mCost > 0, 'both cache buckets priced');
  assert.ok(cb.cache1hCost / 200 > cb.cache5mCost / 300, '1h per-token costs more than 5m');

  // 3. Synthetic JSONL roundtrip
  const tmp = path.join(os.tmpdir(), `cct-smoke-${Date.now()}.jsonl`);
  const lines = [
    {
      type: 'assistant', timestamp: '2026-04-01T10:00:00Z', isSidechain: false, gitBranch: 'main',
      message: {
        model: 'claude-sonnet-4-6',
        usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 0,
                 cache_creation_input_tokens: 0,
                 cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } },
        content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]
      }
    },
    {
      type: 'assistant', timestamp: '2026-04-01T10:01:00Z', isSidechain: false, gitBranch: 'main',
      message: {
        model: 'claude-sonnet-4-6',
        usage: { input_tokens: 50, output_tokens: 30,
                 cache_read_input_tokens: 0, cache_creation_input_tokens: 0,
                 cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } },
        content: [{ type: 'text', text: 'done' }]
      }
    }
  ];
  fs.writeFileSync(tmp, lines.map(l => JSON.stringify(l)).join('\n'));

  const conv = await parseConversation(tmp);
  assert.ok(conv.totalCost > 0, 'cost computed');
  const agg = aggregate([conv]);
  const bashTool = agg.byTool.find(t => t.name === 'Bash');
  assert.ok(bashTool && bashTool.cost > 0, 'Bash tool got attribution');
  assert.ok(agg.byBranch.find(b => b.name === 'main'), 'branch tracked');

  // 4. Plan comparison math
  const plan = compareAgainstPlan([{ key: '2026-04', cost: 400 }], 'max20x');
  assert.strictEqual(plan.monthlyUsd, 200);
  assert.strictEqual(plan.rows[0].savings, 200);
  assert.strictEqual(plan.rows[0].verdict, 'plan_strongly_worth');

  fs.unlinkSync(tmp);
  console.log('ok — all smoke tests passed');
})().catch(err => { console.error(err); process.exit(1); });
