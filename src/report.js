'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

function fmt$(n) { return '$' + (Number(n) || 0).toFixed(4); }
function fmtPct(n) { return ((Number(n) || 0) * 100).toFixed(1) + '%'; }

function generateHTML(agg, conversations, planComparison) {
  const topConvs = conversations
    .filter(c => c.totalCost > 0)
    .sort((a, b) => b.totalCost - a.totalCost)
    .slice(0, 30);

  const data = {
    total: agg.total,
    totals: agg.totals,
    byTool: agg.byTool,
    byModel: agg.byModel,
    byBranch: agg.byBranch.slice(0, 20),
    byProject: agg.byProject.slice(0, 30),
    byDay: agg.byDay.slice(-60),
    byMonth: agg.byMonth,
    byHour: agg.byHour,
    sidechain: agg.sidechain,
    mainchain: agg.mainchain,
    plan: planComparison
  };

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Claude Code Cost Report</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
  <style>
    :root {
      --bg: #0f172a; --panel: #1e293b; --text: #e2e8f0; --muted: #94a3b8;
      --accent: #38bdf8; --good: #4ade80; --warn: #fbbf24; --bad: #f87171;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'SF Pro', sans-serif;
           background: var(--bg); color: var(--text); padding: 24px; }
    h1 { margin: 0 0 4px; font-size: 24px; }
    .sub { color: var(--muted); margin-bottom: 24px; }
    .grid { display: grid; gap: 16px; }
    .grid-3 { grid-template-columns: repeat(3, 1fr); }
    .grid-2 { grid-template-columns: 1fr 1fr; }
    .card { background: var(--panel); border-radius: 12px; padding: 20px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4); }
    .kpi-label { color: var(--muted); font-size: 12px; text-transform: uppercase;
                 letter-spacing: 0.05em; }
    .kpi-value { font-size: 28px; font-weight: 700; margin-top: 6px; color: var(--accent); }
    .chart { position: relative; height: 320px; }
    .chart-tall { height: 480px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #334155; }
    th { color: var(--muted); font-weight: 500; font-size: 11px; text-transform: uppercase; }
    tbody tr:hover { background: rgba(56, 189, 248, 0.05); }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .good { color: var(--good); } .bad { color: var(--bad); } .warn { color: var(--warn); }
    .verdict { font-size: 11px; padding: 2px 8px; border-radius: 999px;
               background: #334155; display: inline-block; }
    .verdict.plan_worth, .verdict.plan_strongly_worth { background: #14532d; color: var(--good); }
    .verdict.plan_marginal { background: #713f12; color: var(--warn); }
    .verdict.plan_not_worth { background: #7f1d1d; color: var(--bad); }
    section { margin-top: 32px; }
    section h2 { font-size: 16px; margin-bottom: 12px; color: var(--accent); }
  </style>
</head>
<body>
  <h1>Claude Code Cost Report</h1>
  <div class="sub">Generated ${new Date().toLocaleString()} · ${conversations.length} conversations analyzed</div>

  <div class="grid grid-3">
    <div class="card"><div class="kpi-label">Total cost</div>
      <div class="kpi-value">${fmt$(data.total)}</div></div>
    <div class="card"><div class="kpi-label">Cache hit ratio</div>
      <div class="kpi-value">${fmtPct(data.totals.cacheHitRatio)}</div></div>
    <div class="card"><div class="kpi-label">Subagent share</div>
      <div class="kpi-value">${fmtPct(data.sidechain.cost / Math.max(data.total, 1e-9))}</div></div>
  </div>

  ${planComparison ? renderPlanCard(planComparison) : ''}

  <section>
    <h2>Daily cost (last 60 days)</h2>
    <div class="card"><div class="chart"><canvas id="chartDaily"></canvas></div></div>
  </section>

  <section>
    <h2>Cost by month</h2>
    <div class="card"><div class="chart"><canvas id="chartMonth"></canvas></div></div>
  </section>

  <div class="grid grid-2">
    <section>
      <h2>Cost by tool</h2>
      <div class="card"><div class="chart"><canvas id="chartTools"></canvas></div></div>
    </section>
    <section>
      <h2>Cost by model</h2>
      <div class="card"><div class="chart"><canvas id="chartModels"></canvas></div></div>
    </section>
  </div>

  <div class="grid grid-2">
    <section>
      <h2>Cost by git branch</h2>
      <div class="card"><div class="chart"><canvas id="chartBranches"></canvas></div></div>
    </section>
    <section>
      <h2>Cost by hour of day</h2>
      <div class="card"><div class="chart"><canvas id="chartHours"></canvas></div></div>
    </section>
  </div>

  <section>
    <h2>Top tools (detail)</h2>
    <div class="card">
      <table>
        <thead><tr><th>Tool</th><th class="num">Calls</th><th class="num">Cost</th><th class="num">Share</th></tr></thead>
        <tbody>${data.byTool.map(t => `
          <tr><td>${escapeHtml(t.name)}</td><td class="num">${t.calls || '—'}</td>
          <td class="num">${fmt$(t.cost)}</td>
          <td class="num">${fmtPct(t.cost / Math.max(data.total, 1e-9))}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>

  <section>
    <h2>Top conversations</h2>
    <div class="card">
      <table>
        <thead><tr><th>Title</th><th>Project</th><th class="num">Cost</th>
          <th class="num">Msgs</th><th class="num">Cache hit</th><th>Date</th></tr></thead>
        <tbody>${topConvs.map(c => `
          <tr>
            <td>${escapeHtml(c.conversationTitle || '(untitled)')}</td>
            <td>${escapeHtml((c.projectName || '').slice(-40))}</td>
            <td class="num">${fmt$(c.totalCost)}</td>
            <td class="num">${c.assistantCount}</td>
            <td class="num">${fmtPct(c.cacheHitRatio)}</td>
            <td>${c.startTime ? new Date(c.startTime).toLocaleDateString() : ''}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>

  <script>
    const data = ${JSON.stringify(data)};
    const COLORS = ['#38bdf8','#a78bfa','#f472b6','#fbbf24','#4ade80','#f87171','#facc15','#22d3ee','#fb923c','#c084fc'];

    const baseOpts = (yLabel) => ({
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#cbd5e1' } },
        tooltip: { callbacks: { label: ctx => ctx.dataset.label + ': $' + (+ctx.parsed.y || +ctx.parsed.x || 0).toFixed(4) } }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: '#334155' } },
        y: { ticks: { color: '#94a3b8', callback: v => '$' + v.toFixed(2) }, grid: { color: '#334155' } }
      }
    });

    new Chart(document.getElementById('chartDaily'), {
      type: 'line',
      data: {
        labels: data.byDay.map(d => d.key),
        datasets: [{ label: 'Daily cost', data: data.byDay.map(d => d.cost),
                     borderColor: '#38bdf8', backgroundColor: 'rgba(56,189,248,0.2)', fill: true, tension: 0.2 }]
      }, options: baseOpts()
    });

    new Chart(document.getElementById('chartMonth'), {
      type: 'bar',
      data: {
        labels: data.byMonth.map(d => d.key),
        datasets: [{ label: 'Monthly cost', data: data.byMonth.map(d => d.cost),
                     backgroundColor: '#a78bfa' }]
      }, options: baseOpts()
    });

    new Chart(document.getElementById('chartTools'), {
      type: 'bar',
      data: {
        labels: data.byTool.slice(0, 15).map(t => t.name),
        datasets: [{ label: 'Cost', data: data.byTool.slice(0, 15).map(t => t.cost),
                     backgroundColor: COLORS }]
      },
      options: { ...baseOpts(), indexAxis: 'y',
        scales: {
          x: { ticks: { color: '#94a3b8', callback: v => '$' + v.toFixed(2) }, grid: { color: '#334155' } },
          y: { ticks: { color: '#cbd5e1' }, grid: { color: '#334155' } }
        }}
    });

    new Chart(document.getElementById('chartModels'), {
      type: 'doughnut',
      data: {
        labels: data.byModel.map(m => m.name),
        datasets: [{ data: data.byModel.map(m => m.cost), backgroundColor: COLORS }]
      },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#cbd5e1' } },
        tooltip: { callbacks: { label: ctx => ctx.label + ': $' + (+ctx.parsed).toFixed(4) } } } }
    });

    new Chart(document.getElementById('chartBranches'), {
      type: 'bar',
      data: {
        labels: data.byBranch.map(b => b.name),
        datasets: [{ label: 'Cost', data: data.byBranch.map(b => b.cost), backgroundColor: '#4ade80' }]
      }, options: { ...baseOpts(), indexAxis: 'y',
        scales: {
          x: { ticks: { color: '#94a3b8', callback: v => '$' + v.toFixed(2) }, grid: { color: '#334155' } },
          y: { ticks: { color: '#cbd5e1' }, grid: { color: '#334155' } }
        }}
    });

    new Chart(document.getElementById('chartHours'), {
      type: 'bar',
      data: {
        labels: data.byHour.map(h => h.hour + ':00'),
        datasets: [{ label: 'Cost by hour', data: data.byHour.map(h => h.cost), backgroundColor: '#fbbf24' }]
      }, options: baseOpts()
    });
  </script>
</body>
</html>`;

  const out = path.join(os.tmpdir(), `claude-costs-${Date.now()}.html`);
  fs.writeFileSync(out, html);
  return out;
}

function renderPlanCard(p) {
  const s = p.summary || {};
  const verdict = (s.recommendation || '').toLowerCase();
  return `
  <section>
    <h2>Plan vs API equivalent — ${escapeHtml(p.planLabel)} ($${p.monthlyUsd}/mo${p.seats > 1 ? ' × ' + p.seats + ' seats' : ''})</h2>
    <div class="card">
      <div class="grid grid-3" style="margin-bottom:16px">
        <div><div class="kpi-label">Months tracked</div><div class="kpi-value">${s.months || 0}</div></div>
        <div><div class="kpi-label">Net savings</div>
          <div class="kpi-value ${(s.netSavings || 0) >= 0 ? 'good' : 'bad'}">${fmt$(s.netSavings || 0)}</div></div>
        <div><div class="kpi-label">Avg usage / plan</div>
          <div class="kpi-value">${s.avgRatio != null ? s.avgRatio.toFixed(2) + '×' : '—'}</div></div>
      </div>
      <div class="sub">${escapeHtml(s.recommendation || '')}</div>
      <table>
        <thead><tr><th>Month</th><th class="num">API equiv</th><th class="num">Plan cost</th>
          <th class="num">Savings</th><th class="num">Ratio</th><th>Verdict</th></tr></thead>
        <tbody>${p.rows.map(r => `
          <tr><td>${r.month}</td>
            <td class="num">${fmt$(r.apiEquivalent)}</td>
            <td class="num">${fmt$(r.planCost)}</td>
            <td class="num ${r.savings >= 0 ? 'good' : 'bad'}">${fmt$(r.savings)}</td>
            <td class="num">${r.ratio != null ? r.ratio.toFixed(2) + '×' : '—'}</td>
            <td><span class="verdict ${r.verdict}">${r.verdict.replace(/_/g, ' ')}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>`;
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

module.exports = { generateHTML };
