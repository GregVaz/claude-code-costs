'use strict';

// Pricing per million tokens (USD).
// Source: Anthropic public pricing as of 2026-05.
// Cache write 5m and 1h are different SKUs; cache_read is the cheap reuse rate.
const MODELS = {
  // ---- Claude 4.x family ----
  'claude-opus-4-7':            { input: 15.0, output: 75.0, cache_5m: 18.75, cache_1h: 30.0, cache_read: 1.5  },
  'claude-opus-4-6':            { input: 15.0, output: 75.0, cache_5m: 18.75, cache_1h: 30.0, cache_read: 1.5  },
  'claude-opus-4-5':            { input: 15.0, output: 75.0, cache_5m: 18.75, cache_1h: 30.0, cache_read: 1.5  },
  'claude-opus-4-20250514':     { input: 15.0, output: 75.0, cache_5m: 18.75, cache_1h: 30.0, cache_read: 1.5  },

  'claude-sonnet-4-6':          { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },
  'claude-sonnet-4-5':          { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },
  'claude-sonnet-4-20250514':   { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },

  'claude-haiku-4-5':           { input: 1.0,  output: 5.0,  cache_5m: 1.25,  cache_1h: 2.0,  cache_read: 0.1  },
  'claude-haiku-4-5-20251001':  { input: 1.0,  output: 5.0,  cache_5m: 1.25,  cache_1h: 2.0,  cache_read: 0.1  },

  // ---- Claude 3.x family (legacy, kept for older logs) ----
  'claude-3-7-sonnet-20250219': { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },
  'claude-3-5-sonnet-20241022': { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },
  'claude-3-5-sonnet-20240620': { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },
  'claude-3-5-haiku-20241022':  { input: 0.8,  output: 4.0,  cache_5m: 1.0,   cache_1h: 1.6,  cache_read: 0.08 },
  'claude-3-opus-20240229':     { input: 15.0, output: 75.0, cache_5m: 18.75, cache_1h: 30.0, cache_read: 1.5  },
  'claude-3-sonnet-20240229':   { input: 3.0,  output: 15.0, cache_5m: 3.75,  cache_1h: 6.0,  cache_read: 0.3  },
  'claude-3-haiku-20240307':    { input: 0.25, output: 1.25, cache_5m: 0.3,   cache_1h: 0.5,  cache_read: 0.03 }
};

// Family fallback when an exact model id isn't in the table.
function familyFallback(model) {
  if (!model) return MODELS['claude-sonnet-4-6'];
  const m = model.toLowerCase();
  if (m.includes('opus'))   return MODELS['claude-opus-4-7'];
  if (m.includes('haiku'))  return MODELS['claude-haiku-4-5'];
  if (m.includes('sonnet')) return MODELS['claude-sonnet-4-6'];
  return MODELS['claude-sonnet-4-6'];
}

function pricingFor(model) {
  return MODELS[model] || familyFallback(model);
}

// usage shape from Claude Code JSONL:
//   { input_tokens, output_tokens,
//     cache_creation_input_tokens, cache_read_input_tokens,
//     cache_creation: { ephemeral_5m_input_tokens, ephemeral_1h_input_tokens } }
function costBreakdown(usage, model) {
  if (!usage) return zeroCost();
  const p = pricingFor(model);

  const input        = usage.input_tokens || 0;
  const output       = usage.output_tokens || 0;
  const cacheRead    = usage.cache_read_input_tokens || 0;
  const cacheCreate  = usage.cache_creation_input_tokens || 0;
  const cache5m = usage.cache_creation && usage.cache_creation.ephemeral_5m_input_tokens != null
    ? usage.cache_creation.ephemeral_5m_input_tokens
    : cacheCreate;
  const cache1h = usage.cache_creation && usage.cache_creation.ephemeral_1h_input_tokens != null
    ? usage.cache_creation.ephemeral_1h_input_tokens
    : 0;

  const inputCost      = (input       * p.input)      / 1e6;
  const outputCost     = (output      * p.output)     / 1e6;
  const cache5mCost    = (cache5m     * p.cache_5m)   / 1e6;
  const cache1hCost    = (cache1h     * p.cache_1h)   / 1e6;
  const cacheReadCost  = (cacheRead   * p.cache_read) / 1e6;

  return {
    input, output, cache5m, cache1h, cacheRead,
    inputCost, outputCost, cache5mCost, cache1hCost, cacheReadCost,
    total: inputCost + outputCost + cache5mCost + cache1hCost + cacheReadCost
  };
}

function zeroCost() {
  return {
    input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0,
    inputCost: 0, outputCost: 0, cache5mCost: 0, cache1hCost: 0, cacheReadCost: 0,
    total: 0
  };
}

function knownModels() {
  return Object.keys(MODELS);
}

module.exports = { pricingFor, costBreakdown, zeroCost, knownModels };
