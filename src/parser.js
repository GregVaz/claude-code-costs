'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { costBreakdown } = require('./pricing');

// Parses a single JSONL conversation file into a normalized event list and
// per-conversation rollup. Streaming, line-by-line — safe for huge files.
async function parseConversation(filePath) {
  const stream = fs.createReadStream(filePath);
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  const events = [];
  let conversationTitle = '';
  let summary = '';
  let firstUserMessage = '';
  let cwd = '';
  let sessionId = '';
  let startTime = null;
  let endTime = null;
  let assistantCount = 0;
  let messageCount = 0;
  let totalCost = 0;
  let totalCache5m = 0, totalCache1h = 0, totalCacheRead = 0, totalInput = 0, totalOutput = 0;

  // For tool attribution we need to walk in order. We store:
  //   pendingTools: list of { tool_use_id, name, msgIndex } from prior assistant
  //   so the NEXT assistant message's input cost can be split among those tools.
  let pendingTools = [];

  for await (const raw of rl) {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { continue; }
    messageCount++;

    if (msg.timestamp) {
      const t = new Date(msg.timestamp);
      if (!isNaN(t)) {
        if (!startTime || t < startTime) startTime = t;
        if (!endTime   || t > endTime)   endTime   = t;
      }
    }
    if (msg.cwd && !cwd) cwd = msg.cwd;
    if (msg.sessionId && !sessionId) sessionId = msg.sessionId;

    // Summary lines (Claude Code writes these for thread titles)
    if (msg.type === 'summary' && msg.summary && !summary) summary = msg.summary;

    // First user message (fallback title)
    if (msg.type === 'user' && !firstUserMessage) {
      const c = msg.message && msg.message.content;
      if (typeof c === 'string') firstUserMessage = c.slice(0, 120);
      else if (Array.isArray(c)) {
        const text = c.find(b => b && b.type === 'text');
        if (text && text.text) firstUserMessage = text.text.slice(0, 120);
      }
    }

    // Only assistant messages have usage/cost.
    if (msg.type !== 'assistant' || !msg.message) continue;
    const inner = msg.message;
    const usage = inner.usage;
    const model = inner.model;
    if (!usage || !model) continue;

    assistantCount++;
    const cb = costBreakdown(usage, model);
    totalCost += cb.total;
    totalInput += cb.input;
    totalOutput += cb.output;
    totalCache5m += cb.cache5m;
    totalCache1h += cb.cache1h;
    totalCacheRead += cb.cacheRead;

    // Find tool_use blocks emitted by this assistant turn.
    const content = Array.isArray(inner.content) ? inner.content : [];
    const toolUses = content.filter(b => b && b.type === 'tool_use')
      .map(b => ({ id: b.id, name: b.name || 'Unknown', inputBytes: estimateBytes(b.input) }));
    const hasText = content.some(b => b && (b.type === 'text' || b.type === 'thinking'));

    // OUTPUT cost split: if the assistant emitted tool calls, attribute the
    // output cost to those tools (proportionally to their input json size).
    // If it also produced text/thinking, give a baseline share to "_text".
    // If no tools, all output goes to "_text".
    const outputAttribution = splitOutput(cb.outputCost, toolUses, hasText);

    // INPUT cost split: the input/cache_creation/cache_read of THIS assistant
    // message corresponds to the tool_results that came back from the PREVIOUS
    // assistant turn's tool_use blocks. So this turn's input cost is attributed
    // to the pending tools left behind by the previous turn.
    const inputCost = cb.inputCost + cb.cache5mCost + cb.cache1hCost + cb.cacheReadCost;
    const inputAttribution = splitInput(inputCost, pendingTools);

    events.push({
      kind: 'assistant',
      timestamp: msg.timestamp,
      model,
      isSidechain: !!msg.isSidechain,
      gitBranch: msg.gitBranch || '',
      cost: cb,
      tools: toolUses.map(t => t.name),
      // Attribution map: { toolName | "_text" : usdAmount }
      attribution: mergeAttribution(outputAttribution, inputAttribution)
    });

    pendingTools = toolUses;
  }

  if (!conversationTitle) {
    conversationTitle = summary || firstUserMessage || 'Untitled conversation';
  }

  // Cache hit ratio: cache_read / (cache_read + cache_create + raw_input)
  const totalReadable = totalCacheRead + totalCache5m + totalCache1h + totalInput;
  const cacheHitRatio = totalReadable > 0 ? totalCacheRead / totalReadable : 0;

  return {
    conversationId: path.basename(filePath, '.jsonl'),
    conversationTitle: conversationTitle.replace(/\n/g, ' ').slice(0, 120),
    cwd,
    sessionId,
    startTime,
    endTime,
    durationMin: startTime && endTime ? (endTime - startTime) / 60000 : 0,
    messageCount,
    assistantCount,
    totalCost,
    cacheHitRatio,
    tokens: {
      input: totalInput,
      output: totalOutput,
      cache5m: totalCache5m,
      cache1h: totalCache1h,
      cacheRead: totalCacheRead
    },
    events
  };
}

function estimateBytes(value) {
  if (value == null) return 1;
  try { return Buffer.byteLength(JSON.stringify(value)); } catch (e) { return 1; }
}

function splitOutput(outputCost, toolUses, hasText) {
  if (outputCost <= 0) return {};
  if (toolUses.length === 0) return { _text: outputCost };

  // Reserve 10% baseline for _text if there is text/thinking next to tools.
  const baseline = hasText ? outputCost * 0.10 : 0;
  const remain = outputCost - baseline;

  const totalBytes = toolUses.reduce((s, t) => s + t.inputBytes, 0) || toolUses.length;
  const out = {};
  for (const t of toolUses) {
    const share = (t.inputBytes / totalBytes) * remain;
    out[t.name] = (out[t.name] || 0) + share;
  }
  if (baseline > 0) out._text = baseline;
  return out;
}

function splitInput(inputCost, pendingTools) {
  if (inputCost <= 0) return {};
  if (!pendingTools || pendingTools.length === 0) {
    // First user turn or no preceding tool_use; charge to _user_input bucket.
    return { _user_input: inputCost };
  }
  const out = {};
  const share = inputCost / pendingTools.length;
  for (const t of pendingTools) {
    out[t.name] = (out[t.name] || 0) + share;
  }
  return out;
}

function mergeAttribution(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = (out[k] || 0) + b[k];
  return out;
}

async function discoverConversations(claudeProjectsDir, onProgress) {
  if (!fs.existsSync(claudeProjectsDir)) {
    throw new Error(`Claude projects directory not found: ${claudeProjectsDir}`);
  }
  const projectDirs = fs.readdirSync(claudeProjectsDir)
    .filter(d => {
      try { return fs.statSync(path.join(claudeProjectsDir, d)).isDirectory(); }
      catch (e) { return false; }
    });

  const out = [];
  let processed = 0;
  const total = projectDirs.reduce((acc, d) => {
    try {
      return acc + fs.readdirSync(path.join(claudeProjectsDir, d))
        .filter(f => f.endsWith('.jsonl')).length;
    } catch (e) { return acc; }
  }, 0);

  for (const projectDir of projectDirs) {
    const projectPath = path.join(claudeProjectsDir, projectDir);
    let files = [];
    try { files = fs.readdirSync(projectPath).filter(f => f.endsWith('.jsonl')); }
    catch (e) { continue; }
    for (const f of files) {
      processed++;
      if (onProgress) onProgress(processed, total);
      try {
        const conv = await parseConversation(path.join(projectPath, f));
        conv.projectName = projectDir;
        out.push(conv);
      } catch (e) {
        // Skip corrupt files but report once at the end.
        if (process.env.DEBUG_COSTS) console.error(`Failed to parse ${f}:`, e.message);
      }
    }
  }
  return out;
}

module.exports = { parseConversation, discoverConversations };
