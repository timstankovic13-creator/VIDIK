'use strict';

const compatibleResourceUnits = typeof module !== 'undefined' && module.exports
  ? require('./vidik-resource-optimization').compatibleResourceUnits
  : (expected, actual) => {
      if (!expected || !actual) return false;
      if (String(expected).trim() === String(actual).trim()) return true;
      const currency = unit => { const match = String(unit || '').toUpperCase().match(/\\b(CAD|USD|AUD|EUR|GBP)\\b/); return match ? match[1] : null; };
      const left = currency(expected), right = currency(actual);
      return Boolean(left && right && left === right);
    };

const MAX_SEGMENTS = 100;
const MAX_STATES = 50000;
const finite = value => Number.isFinite(Number(value));
const unique = values => [...new Set((Array.isArray(values) ? values : []).map(value => String(value ?? '').trim()).filter(Boolean))];
const keyFor = value => Number(value.toFixed(10)).toFixed(10);

function validatePortfolioInputs({ budget, candidates = [], assumptions = {} } = {}) {
  const failures = [];
  if (!budget || !finite(budget.amount) || Number(budget.amount) <= 0) failures.push('positive-finite-budget-required');
  if (!String(budget?.unit || '').trim()) failures.push('budget-unit-required');
  if (!Array.isArray(candidates) || !candidates.length) failures.push('portfolio-candidates-required');
  if (assumptions.effectsAdditive !== true) failures.push('evidence-backed-additive-effects-assumption-required');
  if (unique(assumptions.interactionEvidenceIds).length < 2) failures.push('independent-interaction-evidence-required');
  if (unique(assumptions.interactionIndependenceGroups).length < 2) failures.push('independent-interaction-sources-required');

  const normalized = [];
  const seen = new Set();
  let commonEffectUnit = null;
  let totalSegments = 0;

  for (const raw of Array.isArray(candidates) ? candidates : []) {
    const id = String(raw?.id || '').trim();
    const rowFailures = [];
    if (!id) rowFailures.push('candidate-id-required');
    if (seen.has(id)) rowFailures.push('candidate-id-duplicate');
    if (id) seen.add(id);
    if (raw?.status !== 'ADMISSIBLE') rowFailures.push('candidate-not-admissible');
    const effectUnit = String(raw?.effectUnit || '').trim();
    const resourceUnit = String(raw?.resourceUnit || '').trim();
    if (!effectUnit) rowFailures.push('candidate-effect-unit-required');
    if (!resourceUnit || !compatibleResourceUnits(budget?.unit, resourceUnit)) rowFailures.push('candidate-resource-unit-incompatible');
    if (effectUnit) {
      if (commonEffectUnit && effectUnit !== commonEffectUnit) rowFailures.push('incomparable-effect-units');
      else commonEffectUnit = effectUnit;
    }
    if (!Array.isArray(raw?.marginalReturns) || !raw.marginalReturns.length) rowFailures.push('evidence-backed-marginal-return-schedule-required');

    const segments = [];
    for (let index = 0; index < (Array.isArray(raw?.marginalReturns) ? raw.marginalReturns.length : 0); index++) {
      const segment = raw.marginalReturns[index] || {};
      const evidenceIds = unique(segment.evidenceIds);
      const sourceIds = unique(segment.sourceIds);
      const independenceGroups = unique(segment.independenceGroups);
      const resource = Number(segment.resource);
      const effect = Number(segment.effect);
      const low = Number(segment.uncertainty?.low);
      const high = Number(segment.uncertainty?.high);
      const segmentFailures = [];
      if (segment.verified !== true) segmentFailures.push('marginal-segment-not-verified');
      if (!finite(resource) || resource <= 0) segmentFailures.push('marginal-segment-resource-invalid');
      if (!finite(effect) || effect < 0) segmentFailures.push('marginal-segment-effect-invalid');
      if (!finite(low) || !finite(high) || low < 0 || high < low || low > effect || high < effect) segmentFailures.push('marginal-segment-uncertainty-invalid');
      if (evidenceIds.length < 3) segmentFailures.push('marginal-segment-evidence-lineage-incomplete');
      if (sourceIds.length < 2) segmentFailures.push('marginal-segment-source-lineage-incomplete');
      if (independenceGroups.length < 2) segmentFailures.push('marginal-segment-independent-source-groups-incomplete');
      if (segmentFailures.length) rowFailures.push(...segmentFailures.map(reason => `segment-${index}:${reason}`));
      segments.push({ index, resource, effect, low, high, evidenceIds, sourceIds, independenceGroups, verified: segment.verified === true });
    }
    totalSegments += segments.length;
    if (rowFailures.length) failures.push({ candidateId: id || null, reasons: unique(rowFailures) });
    normalized.push({ id, name: String(raw?.name || id), effectUnit, resourceUnit, segments });
  }

  if (totalSegments > MAX_SEGMENTS) failures.push({ candidateId: null, reasons: ['portfolio-segment-limit-exceeded'] });
  return {
    valid: failures.length === 0,
    failures,
    normalized,
    effectUnit: commonEffectUnit,
    resourceUnit: String(budget?.unit || '').trim(),
    totalSegments
  };
}

function allocationOptions(candidate, valueKey) {
  const options = [{ resource: 0, effect: 0, segments: [] }];
  let resource = 0;
  let effect = 0;
  const selected = [];
  for (const segment of candidate.segments) {
    resource += segment.resource;
    effect += segment[valueKey];
    selected.push({
      candidateId: candidate.id,
      candidateName: candidate.name,
      segmentIndex: segment.index,
      resource: segment.resource,
      effect: segment[valueKey],
      pointEffect: segment.effect,
      uncertainty: { low: segment.low, high: segment.high },
      effectUnit: candidate.effectUnit,
      resourceUnit: candidate.resourceUnit,
      evidenceIds: segment.evidenceIds,
      sourceIds: segment.sourceIds
    });
    options.push({ resource, effect, segments: selected.slice() });
  }
  return options;
}

function optimizeScenario(candidates, budget, valueKey, maxStates = MAX_STATES) {
  if (!Number.isInteger(maxStates) || maxStates < 1) throw new Error('portfolio-state-limit-invalid');
  let states = new Map([[keyFor(0), { resource: 0, effect: 0, selected: [] }]]);
  for (const candidate of candidates) {
    const choices = allocationOptions(candidate, valueKey);
    const next = new Map();
    for (const state of states.values()) {
      for (const choice of choices) {
        const resource = state.resource + choice.resource;
        if (resource > budget + 1e-7) continue;
        const effect = state.effect + choice.effect;
        const key = keyFor(resource);
        const current = next.get(key);
        const selected = [...state.selected, ...choice.segments];
        if (!current || effect > current.effect + 1e-10 ||
          (Math.abs(effect - current.effect) <= 1e-10 && JSON.stringify(selected.map(x => [x.candidateId,x.segmentIndex])) < JSON.stringify(current.selected.map(x => [x.candidateId,x.segmentIndex])))) {
          next.set(key, { resource, effect, selected });
          if (next.size > maxStates) return { status: 'BLOCKED', reason: 'portfolio-state-space-limit-exceeded', stateCount: next.size };
        }
      }
    }
    states = next;
  }
  const best = [...states.values()].sort((a,b) => b.effect-a.effect || a.resource-b.resource || JSON.stringify(a.selected.map(x=>[x.candidateId,x.segmentIndex])).localeCompare(JSON.stringify(b.selected.map(x=>[x.candidateId,x.segmentIndex]))))[0] || { resource: 0, effect: 0, selected: [] };
  const selectedByCandidate = Object.fromEntries(candidates.map(candidate => [candidate.id, best.selected.filter(item => item.candidateId === candidate.id).length]));
  const nextTranches = candidates.map(candidate => {
    const index = selectedByCandidate[candidate.id];
    const segment = candidate.segments[index];
    return segment ? {
      candidateId: candidate.id,
      segmentIndex: segment.index,
      resource: segment.resource,
      pointEffect: segment.effect,
      scenarioEffect: segment[valueKey],
      efficiency: segment[valueKey] / segment.resource,
      fundableWithRemainingBudget: segment.resource <= budget - best.resource + 1e-7,
      evidenceIds: segment.evidenceIds
    } : null;
  }).filter(Boolean).sort((a,b) => b.efficiency-a.efficiency || a.candidateId.localeCompare(b.candidateId));
  return {
    status: 'OPTIMIZED',
    budget,
    budgetUsed: best.resource,
    remainingBudget: Math.max(0, budget - best.resource),
    totalEffect: best.effect,
    selected: best.selected,
    selectedByCandidate,
    nextTranches,
    opportunityCosts: nextTranches.map(item => ({ candidateId: item.candidateId, foregoneNextTrancheEffect: item.pointEffect, foregoneResource: item.resource, effectUnit: candidates.find(candidate => candidate.id === item.candidateId)?.effectUnit || null, fundableWithRemainingBudget: item.fundableWithRemainingBudget, evidenceIds: item.evidenceIds })),
    stateCount: states.size,
    method: 'exact-discrete-dynamic-programming-with-sequential-candidate-tranches'
  };
}

function allocationSignature(scenario) {
  return (scenario?.selected || []).map(item => `${item.candidateId}:${item.segmentIndex}`).sort().join('|');
}

function evaluatePortfolioAllocation({ budget, candidates = [], assumptions = {} } = {}) {
  const validation = validatePortfolioInputs({ budget, candidates, assumptions });
  if (!validation.valid) {
    return {
      schemaVersion: 'vidik.evidence-gated-portfolio.v1',
      status: 'BLOCKED',
      validation: { failures: validation.failures },
      scenarios: null,
      recommendationEligible: false,
      effectsImported: false,
      feedback: 'Portfolio allocation is blocked until every candidate tranche, uncertainty range, independent evidence lineage, common outcome unit, and additive-interaction assumption is explicitly verified.'
    };
  }

  const amount = Number(budget.amount);
  const point = optimizeScenario(validation.normalized, amount, 'effect');
  const downside = optimizeScenario(validation.normalized, amount, 'low');
  const upside = optimizeScenario(validation.normalized, amount, 'high');
  if ([point, downside, upside].some(item => item.status !== 'OPTIMIZED')) {
    return {
      schemaVersion: 'vidik.evidence-gated-portfolio.v1',
      status: 'BLOCKED',
      validation: { failures: [{ candidateId: null, reasons: ['portfolio-state-space-limit-exceeded'] }] },
      scenarios: null,
      recommendationEligible: false,
      effectsImported: false,
      feedback: 'Exact portfolio search exceeded its bounded state space; VIDIK did not substitute a heuristic allocation.'
    };
  }

  const signatures = [point, downside, upside].map(allocationSignature);
  const robust = signatures.every(signature => signature === signatures[0]);
  return {
    schemaVersion: 'vidik.evidence-gated-portfolio.v1',
    status: 'OPTIMIZED',
    budget: { amount, unit: validation.resourceUnit },
    objective: { metric: validation.effectUnit, additiveEffects: true, interactionEvidenceIds: unique(assumptions.interactionEvidenceIds), interactionIndependenceGroups: unique(assumptions.interactionIndependenceGroups) },
    scenarios: { point, downside, upside },
    robust,
    allocationSensitiveToUncertainty: !robust,
    recommendationEligible: false,
    effectsImported: false,
    assumptions: { effectsAdditive: true, noAutomaticPartialTrancheFunding: true, evidenceSuppliedMarginalReturnsOnly: true },
    feedback: robust
      ? 'The same evidence-backed tranche allocation maximizes the common additive outcome in point, downside and upside scenarios.'
      : 'The optimal allocation changes under explicit uncertainty bounds. Treat the point allocation as scenario-sensitive and review the affected evidence before committing.'
  };
}

const portfolioOptimizerApi = { validatePortfolioInputs, evaluatePortfolioAllocation, optimizeScenario };
if (typeof module !== 'undefined' && module.exports) module.exports = portfolioOptimizerApi;
if (typeof window !== 'undefined') window.VIDIKDecisionPortfolioOptimizer = portfolioOptimizerApi;
