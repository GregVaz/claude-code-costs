'use strict';

// Reduce a list of parsed conversations into multi-dimensional rollups.
function aggregate(conversations, opts = {}) {
  const { from, to } = opts;
  const fromTs = from ? new Date(from).getTime() : -Infinity;
  const toTs   = to   ? new Date(to).getTime()   :  Infinity;

  const byTool   = new Map(); // toolName -> { cost, calls }
  const byModel  = new Map(); // model -> { cost, input, output, cacheRead, cache5m, cache1h }
  const byBranch = new Map(); // gitBranch -> { cost, conversations:Set }
  const byProject= new Map(); // projectName -> { cost, conversations:Set }
  const byDay    = new Map(); // YYYY-MM-DD -> cost
  const byMonth  = new Map(); // YYYY-MM -> cost
  const byHour   = new Map(); // 0..23 -> cost
  const sidechain = { cost: 0, calls: 0 };
  const mainchain = { cost: 0, calls: 0 };

  let total = 0;
  let totalInput = 0, totalOutput = 0, totalCache5m = 0, totalCache1h = 0, totalCacheRead = 0;

  for (const conv of conversations) {
    if (!conv.events) continue;
    for (const e of conv.events) {
      const t = e.timestamp ? new Date(e.timestamp).getTime() : null;
      if (t != null && (t < fromTs || t > toTs)) continue;

      total += e.cost.total;
      totalInput += e.cost.input;
      totalOutput += e.cost.output;
      totalCache5m += e.cost.cache5m;
      totalCache1h += e.cost.cache1h;
      totalCacheRead += e.cost.cacheRead;

      // By model
      const m = upsert(byModel, e.model, () => ({
        cost: 0, input: 0, output: 0, cache5m: 0, cache1h: 0, cacheRead: 0, calls: 0
      }));
      m.cost += e.cost.total;
      m.input += e.cost.input;
      m.output += e.cost.output;
      m.cache5m += e.cost.cache5m;
      m.cache1h += e.cost.cache1h;
      m.cacheRead += e.cost.cacheRead;
      m.calls += 1;

      // By branch
      const branchKey = e.gitBranch || '(no branch)';
      const b = upsert(byBranch, branchKey, () => ({ cost: 0, conversations: new Set() }));
      b.cost += e.cost.total;
      b.conversations.add(conv.conversationId);

      // By project
      const p = upsert(byProject, conv.projectName || '(unknown)', () => ({ cost: 0, conversations: new Set() }));
      p.cost += e.cost.total;
      p.conversations.add(conv.conversationId);

      // Sidechain split
      const bucket = e.isSidechain ? sidechain : mainchain;
      bucket.cost += e.cost.total;
      bucket.calls += 1;

      // Time rollups
      if (t != null) {
        const date = new Date(t);
        const day = date.toISOString().slice(0, 10);
        const month = date.toISOString().slice(0, 7);
        byDay.set(day, (byDay.get(day) || 0) + e.cost.total);
        byMonth.set(month, (byMonth.get(month) || 0) + e.cost.total);
        const h = date.getHours();
        byHour.set(h, (byHour.get(h) || 0) + e.cost.total);
      }

      // By tool (attribution map already split between input+output)
      for (const [name, amount] of Object.entries(e.attribution || {})) {
        const tool = upsert(byTool, name, () => ({ cost: 0, calls: 0 }));
        tool.cost += amount;
        if (!name.startsWith('_')) tool.calls += 1;
      }
    }
  }

  const totalReadable = totalCacheRead + totalCache5m + totalCache1h + totalInput;
  const cacheHitRatio = totalReadable > 0 ? totalCacheRead / totalReadable : 0;

  return {
    range: { from: from || null, to: to || null },
    total,
    totals: { totalInput, totalOutput, totalCache5m, totalCache1h, totalCacheRead, cacheHitRatio },
    byTool: mapToSorted(byTool, 'cost'),
    byModel: mapToSorted(byModel, 'cost'),
    byBranch: branchToArray(byBranch),
    byProject: branchToArray(byProject),
    byDay: timeMapToArray(byDay),
    byMonth: timeMapToArray(byMonth),
    byHour: hourArray(byHour),
    sidechain, mainchain
  };
}

function upsert(map, key, factory) {
  if (!map.has(key)) map.set(key, factory());
  return map.get(key);
}

function mapToSorted(map, key) {
  return [...map.entries()]
    .map(([k, v]) => ({ name: k, ...v }))
    .sort((a, b) => b[key] - a[key]);
}

function branchToArray(map) {
  return [...map.entries()]
    .map(([k, v]) => ({ name: k, cost: v.cost, conversations: v.conversations.size }))
    .sort((a, b) => b.cost - a.cost);
}

function timeMapToArray(map) {
  return [...map.entries()]
    .map(([k, v]) => ({ key: k, cost: v }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function hourArray(map) {
  const out = [];
  for (let h = 0; h < 24; h++) out.push({ hour: h, cost: map.get(h) || 0 });
  return out;
}

module.exports = { aggregate };
