'use strict';

const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const { discoverConversations } = require('./parser');
const { aggregate } = require('./aggregator');
const { compareAgainstPlan, listPlans } = require('./plan');
const { generateHTML } = require('./report');
const { exportMonthly, exportTools } = require('./csv');

function parseArgs(argv) {
  const args = { _: [], format: 'html', plan: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--no-open') args.noOpen = true;
    else if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq >= 0) args[a.slice(2, eq)] = a.slice(eq + 1);
      else { args[a.slice(2)] = argv[++i]; }
    } else args._.push(a);
  }
  return args;
}

function help() {
  console.log(`claude-code-costs — Analyze Claude Code conversation costs.

Usage:
  npx claude-code-costs [options]

Options:
  --from <YYYY-MM-DD>     Filter events from this date (inclusive)
  --to <YYYY-MM-DD>       Filter events to this date (inclusive)
  --project <substring>   Only include projects matching this substring
  --plan <key>            Compare against a fixed plan (api|pro|max5x|max20x|team|enterprise)
  --plan-price <usd>      Override monthly plan price (use with --plan enterprise)
  --seats <n>             Multiply plan price by N seats
  --format <fmt>          html (default) | json | csv-monthly | csv-tools
  --output <path>         Write the report to this path instead of tmpdir
  --no-open               Do not open the HTML report in a browser
  --dir <path>            Override Claude projects directory (default: ~/.claude/projects)
  -h, --help              Show this help

Examples:
  npx claude-code-costs --plan max20x
  npx claude-code-costs --plan enterprise --plan-price 200 --seats 5
  npx claude-code-costs --from 2026-04-01 --to 2026-04-30 --format csv-monthly --output april.csv
  npx claude-code-costs --project buk-webapp --plan max20x

Available plans:
${Object.entries(listPlans()).map(([k, v]) =>
  `  ${k.padEnd(12)} ${v.label}${v.monthlyUsd != null ? ` ($${v.monthlyUsd}/mo)` : ''}`).join('\n')}
`);
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.help) { help(); return; }

  const claudeProjectsDir = args.dir || path.join(process.env.HOME, '.claude', 'projects');

  let lastReport = 0;
  const onProgress = (done, total) => {
    const now = Date.now();
    if (now - lastReport > 100 || done === total) {
      lastReport = now;
      process.stdout.write(`\rParsing ${done}/${total} files...`);
    }
  };

  const conversations = await discoverConversations(claudeProjectsDir, onProgress);
  process.stdout.write('\n');

  let filtered = conversations;
  if (args.project) {
    const needle = args.project.toLowerCase();
    filtered = filtered.filter(c => (c.projectName || '').toLowerCase().includes(needle));
  }

  const agg = aggregate(filtered, { from: args.from, to: args.to });
  const planComparison = args.plan
    ? compareAgainstPlan(agg.byMonth, args.plan, {
        planPrice: args['plan-price'],
        seats: args.seats
      })
    : null;

  printSummary(agg, filtered.length, planComparison);

  // Format dispatch
  if (args.format === 'json') {
    const out = args.output || path.join(require('os').tmpdir(), `claude-costs-${Date.now()}.json`);
    fs.writeFileSync(out, JSON.stringify({ agg, planComparison }, null, 2));
    console.log(`\nJSON written: ${out}`);
    return;
  }
  if (args.format === 'csv-monthly') {
    const out = args.output || path.join(require('os').tmpdir(), `claude-costs-monthly-${Date.now()}.csv`);
    fs.writeFileSync(out, exportMonthly(planComparison, agg));
    console.log(`\nCSV written: ${out}`);
    return;
  }
  if (args.format === 'csv-tools') {
    const out = args.output || path.join(require('os').tmpdir(), `claude-costs-tools-${Date.now()}.csv`);
    fs.writeFileSync(out, exportTools(agg));
    console.log(`\nCSV written: ${out}`);
    return;
  }

  const reportPath = generateHTML(agg, filtered, planComparison);
  const finalPath = args.output ? (fs.copyFileSync(reportPath, args.output), args.output) : reportPath;
  console.log(`\nHTML report: ${finalPath}`);
  if (!args.noOpen) openInBrowser(finalPath);
}

function printSummary(agg, convCount, planComparison) {
  console.log('\n=== Claude Code Cost Summary ===');
  console.log(`Conversations: ${convCount}`);
  console.log(`Total cost:    $${agg.total.toFixed(4)}`);
  console.log(`Cache hit:     ${(agg.totals.cacheHitRatio * 100).toFixed(1)}%`);
  console.log(`Subagent share: ${((agg.sidechain.cost / Math.max(agg.total, 1e-9)) * 100).toFixed(1)}%`);

  console.log('\nTop tools:');
  agg.byTool.slice(0, 8).forEach(t => {
    const pct = ((t.cost / Math.max(agg.total, 1e-9)) * 100).toFixed(1);
    console.log(`  ${t.name.padEnd(20)} $${t.cost.toFixed(4).padStart(10)}  (${pct}%)`);
  });

  console.log('\nBy model:');
  agg.byModel.slice(0, 6).forEach(m => {
    console.log(`  ${m.name.padEnd(28)} $${m.cost.toFixed(4).padStart(10)}  (${m.calls} calls)`);
  });

  if (planComparison) {
    const s = planComparison.summary || {};
    console.log(`\nPlan: ${planComparison.planLabel} ($${planComparison.monthlyUsd}/mo)`);
    console.log(`  Net savings:    $${(s.netSavings || 0).toFixed(2)} over ${s.months} months`);
    console.log(`  Avg usage/plan: ${s.avgRatio != null ? s.avgRatio.toFixed(2) + 'x' : 'n/a'}`);
    console.log(`  ${s.recommendation || ''}`);
  }
}

function openInBrowser(p) {
  const platform = process.platform;
  const cmd = platform === 'darwin' ? `open "${p}"`
            : platform === 'win32'  ? `start "" "${p}"`
            : `xdg-open "${p}"`;
  exec(cmd, err => {
    if (err) console.log(`Open manually: ${p}`);
  });
}

module.exports = { main };
