'use strict';

function unique(values) { return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))]; }

// Plans a bounded second retrieval round from observed first-round diagnostics.
// This is a plan, not an automatic relevance bypass: all resulting queries still
// pass through the existing source adapters and production relevance gate.
function planAdaptiveRetrieval({ problem, geography, arms = [], sources = [], maxQueries = 4 } = {}) {
  if (!String(problem || '').trim() || !String(geography || '').trim()) {
    throw new Error('adaptive-retrieval-problem-and-geography-required');
  }
  const actions = [];
  const failedSources = unique(arms.flatMap(arm =>
    (arm.sourceDiagnostics || []).filter(source => Number(source.failures || 0) > 0).map(source => source.sourceId)));
  for (const sourceId of failedSources) {
    actions.push({
      type: 'source-health-investigation',
      sourceId,
      reason: 'Observed source failures; diagnose provider status before spending more query budget.',
      executeAutomatically: false
    });
  }

  const best = [...arms].filter(arm => arm.id !== 'baseline' && Number(arm.requestCount || 0) > 0)
    .sort((a, b) => {
      const yieldA = Number(a.uniqueCandidates || 0) / Number(a.requestCount || 1);
      const yieldB = Number(b.uniqueCandidates || 0) / Number(b.requestCount || 1);
      return yieldB - yieldA || String(a.id).localeCompare(String(b.id));
    })[0];
  if (best && Number(best.uniqueCandidates || 0) > 0) {
    actions.push({
      type: 'continue-promising-strategy',
      arm: best.id,
      reason: 'Highest observed unique-candidate yield among non-baseline strategies.',
      executeAutomatically: true
    });
  }

  const missing = unique(arms.flatMap(arm => arm.missingFamilies || []));
  for (const family of missing) {
    actions.push({
      type: 'target-missing-family',
      family,
      query: family + ' ' + String(problem).trim(),
      reason: 'Intervention family remains uncovered after the first retrieval round.',
      executeAutomatically: true
    });
  }

  const attempted = arms.reduce((sum, arm) => sum + Number(arm.uniqueCandidates || 0), 0);
  const rejected = arms.reduce((sum, arm) => sum + Number(arm.rejectedByRelevance || 0), 0);
  const extracted = arms.reduce((sum, arm) => sum + Number(arm.extractedCandidates || 0), 0);
  const rejectionRate = extracted ? rejected / extracted : 0;
  if (!attempted || rejectionRate >= 0.65) {
    actions.push({
      type: 'reformulate-for-scope',
      query: String(problem).trim() + ' ' + String(geography).trim() + ' implemented program evaluation',
      reason: !attempted
        ? 'No candidates survived the first round; test a distinct implementation-oriented formulation.'
        : 'High relevance rejection suggests narrowing toward implemented programs and the target context.',
      executeAutomatically: true
    });
  }

  const priority = actions.filter(action => action.executeAutomatically);
  return {
    schemaVersion: 'vidik.adaptive-retrieval-plan.v1',
    maxQueries: Math.max(0, Math.min(8, Number(maxQueries) || 0)),
    observed: { arms: arms.length, missingFamilies: missing, rejectionRate },
    actions: actions.slice(0, Math.max(0, Number(maxQueries) || 0) + failedSources.length),
    nextQueries: unique(priority.filter(action => action.query).map(action => action.query)).slice(0, Math.max(0, Number(maxQueries) || 0)),
    guardrails: [
      'No relevance-filter relaxation.',
      'No automatic retries until provider failure class and retry-after policy are known.',
      'Every additional candidate remains an unverified lead until independent evidence checks pass.'
    ]
  };
}

module.exports = { planAdaptiveRetrieval };
