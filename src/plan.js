'use strict';

// Plan comparison: maps your real API-equivalent spend against a fixed-price
// subscription so you know if the plan is paying off.
//
// Note on Enterprise: Anthropic's Enterprise tiers are negotiated per-account
// and are NOT publicly listed. The user's "$200/mo" Enterprise is most likely
// the Claude Max 20x plan or a custom seat price. We don't try to detect it
// from logs (logs don't carry plan metadata). Instead we accept --plan and
// --plan-price flags and compute the equivalent.
const PLANS = {
  api:        { label: 'API (pay-per-use)',          monthlyUsd: 0,    note: 'No fixed cost; you pay the API equivalent' },
  pro:        { label: 'Claude Pro',                  monthlyUsd: 20,   note: '~5x lower limits than Max' },
  max5x:      { label: 'Claude Max 5x',               monthlyUsd: 100,  note: '5x Pro usage' },
  max20x:     { label: 'Claude Max 20x',              monthlyUsd: 200,  note: '20x Pro usage; commonly mistaken for "Enterprise $200"' },
  team:       { label: 'Claude for Teams (per seat)', monthlyUsd: 30,   note: 'Per-seat; configure --seats' },
  enterprise: { label: 'Enterprise (custom)',         monthlyUsd: null, note: 'Negotiated; pass --plan-price to set' }
};

function listPlans() { return PLANS; }

function compareAgainstPlan(byMonth, planKey, opts = {}) {
  const planDef = PLANS[planKey] || PLANS.api;
  const monthlyUsd = opts.planPrice != null
    ? Number(opts.planPrice)
    : (planDef.monthlyUsd || 0);
  const seats = opts.seats != null ? Number(opts.seats) : 1;
  const monthlyTotal = monthlyUsd * seats;

  const rows = byMonth.map(({ key, cost }) => {
    const apiEquivalent = cost;
    const planCost = monthlyTotal;
    const savings = apiEquivalent - planCost; // positive => plan saved money
    const ratio = planCost > 0 ? apiEquivalent / planCost : null;
    return {
      month: key,
      apiEquivalent,
      planCost,
      savings,
      ratio,
      verdict: verdictFor(ratio, planCost)
    };
  });

  return {
    plan: planKey,
    planLabel: planDef.label,
    monthlyUsd: monthlyTotal,
    seats,
    note: planDef.note,
    rows,
    summary: summarize(rows, monthlyTotal)
  };
}

function verdictFor(ratio, planCost) {
  if (planCost === 0) return 'n/a';
  if (ratio == null) return 'n/a';
  if (ratio >= 2)   return 'plan_strongly_worth';
  if (ratio >= 1)   return 'plan_worth';
  if (ratio >= 0.5) return 'plan_marginal';
  return 'plan_not_worth';
}

function summarize(rows, monthlyTotal) {
  if (rows.length === 0) return null;
  const totalApi = rows.reduce((s, r) => s + r.apiEquivalent, 0);
  const totalPlan = monthlyTotal * rows.length;
  const avgRatio = monthlyTotal > 0 ? (totalApi / rows.length) / monthlyTotal : null;
  return {
    months: rows.length,
    totalApiEquivalent: totalApi,
    totalPlanCost: totalPlan,
    netSavings: totalApi - totalPlan,
    avgRatio,
    recommendation: recommend(avgRatio, monthlyTotal)
  };
}

function recommend(ratio, planCost) {
  if (planCost === 0) return 'You are on API; switch to a fixed plan only if your monthly API equivalent exceeds the plan price consistently.';
  if (ratio == null)  return 'Not enough data to recommend.';
  if (ratio >= 1.5)   return 'Plan is paying off — keep it.';
  if (ratio >= 1)     return 'Plan is breaking even. Keep it for predictability.';
  if (ratio >= 0.5)   return 'Plan is borderline. Consider downgrading.';
  return 'You are underusing the plan. Consider downgrading or moving to API.';
}

module.exports = { listPlans, compareAgainstPlan };
