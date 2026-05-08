'use strict';

// Minimal CSV writer for finance/expense exports.
function toCsv(rows, columns) {
  const head = columns.map(c => c.header).join(',');
  const body = rows.map(r => columns.map(c => csvCell(c.get(r))).join(',')).join('\n');
  return head + '\n' + body + '\n';
}

function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportMonthly(planComparison, agg) {
  if (planComparison) {
    return toCsv(planComparison.rows, [
      { header: 'month',          get: r => r.month },
      { header: 'api_equivalent', get: r => r.apiEquivalent.toFixed(6) },
      { header: 'plan_cost',      get: r => r.planCost.toFixed(2) },
      { header: 'savings',        get: r => r.savings.toFixed(6) },
      { header: 'ratio',          get: r => r.ratio != null ? r.ratio.toFixed(4) : '' },
      { header: 'verdict',        get: r => r.verdict }
    ]);
  }
  return toCsv(agg.byMonth, [
    { header: 'month', get: r => r.key },
    { header: 'cost',  get: r => r.cost.toFixed(6) }
  ]);
}

function exportTools(agg) {
  return toCsv(agg.byTool, [
    { header: 'tool',  get: r => r.name },
    { header: 'calls', get: r => r.calls || 0 },
    { header: 'cost',  get: r => r.cost.toFixed(6) }
  ]);
}

module.exports = { exportMonthly, exportTools };
