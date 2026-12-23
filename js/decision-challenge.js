'use strict';

const crypto = require('node:crypto');

const SEVERITY = { blocker: 0, major: 1, warning: 2, information: 3 };

function unique(values) {
  return [...new Set(values.filter(value => value !== null && value !== undefined && String(value).trim()))];
}

function challenge(id, severity, question, reason, evidenceRefs = []) {
  return { id, severity, blocking: severity === 'blocker', question, reason, evidenceRefs: unique(evidenceRefs) };
}

function candidateSourceGroups(candidate) {
  const evidence = Array.isArray(candidate?.evidence) ? candidate.evidence : [];
  return unique(evidence
    .filter(item => item && item.evidenceLeadOnly !== true && item.leadOnly !== true)
    .map(item => item.independenceGroup || item.sourceGroup || item.sourceId || item.providerId || item.provider || null));
}

/**
 * Deterministic, evidence-bound adversarial review.
 * It identifies questions a decision owner must resolve; it never invents effects,
 * imports comparable-city outcomes, or changes recommendation eligibility.
 */
function buildDecisionChallenge({ run = {}, promotion = {}, transfer = {}, operational = {}, readiness = {} } = {}) {
  const challenges = [];
  const candidates = Array.isArray(run.candidates) ? run.candidates : [];
  const searches = Array.isArray(run.sourceSearches) ? run.sourceSearches : [];
  const analysis = run.analysis || {};

  if (run.statusQuo?.explicit !== true && run.counterfactual?.statusQuo?.explicit !== true) {
    challenges.push(challenge(
      'explicit-status-quo-required', 'blocker',
      'What happens if the organization makes no change?',
      'The decision record does not contain an explicitly established status quo. Alternatives cannot be evaluated against an assumed or zero baseline.',
      ['statusQuo']
    ));
  }

  if (!candidates.length) {
    challenges.push(challenge(
      'no-intervention-alternatives', 'blocker',
      'What credible alternatives have actually been identified?',
      'The discovery run contains no intervention candidates. VIDIK must not manufacture a recommendation from an empty option set.',
      ['candidates']
    ));
  } else if (candidates.length === 1) {
    challenges.push(challenge(
      'single-option-decision', 'major',
      'Has the search missed a materially different alternative?',
      'Only one candidate is present; the decision owner should test whether prevention, service, policy, infrastructure, or delivery alternatives were considered.',
      ['candidates']
    ));
  }

  const failed = searches.filter(item => ['failed', 'search-failed', 'error', 'blocked'].includes(String(item.status || '').toLowerCase()));
  if (failed.length) {
    challenges.push(challenge(
      'source-retrieval-failures', 'major',
      'Could unavailable sources materially change the option set?',
      `${failed.length} source search(es) failed. The current candidate universe may be incomplete.`,
      failed.map(item => item.sourceId || item.sourceType)
    ));
  }

  const unsearched = searches.filter(item => ['not-searched', 'not-run', 'skipped'].includes(String(item.status || '').toLowerCase()));
  if (unsearched.length) {
    challenges.push(challenge(
      'required-sources-unsearched', 'major',
      'Why were required source types not searched?',
      `${unsearched.length} source search(es) were not executed; absence of results is not evidence of absence.`,
      unsearched.map(item => item.sourceId || item.sourceType)
    ));
  }

  const gaps = candidates.filter(item => item.evidenceState === 'evidence-gap' || item.evidenceState === 'incomplete');
  if (gaps.length) {
    challenges.push(challenge(
      'candidate-evidence-gaps', 'major',
      'Which missing evidence could change the decision?',
      `${gaps.length} candidate(s) have an evidence gap. They must remain visible as incomplete rather than being treated as ineffective.`,
      gaps.map(item => item.id)
    ));
  }

  const thin = candidates.filter(item => {
    const groups = candidateSourceGroups(item);
    return groups.length <= 1;
  });
  if (thin.length) {
    challenges.push(challenge(
      'single-source-support', 'warning',
      'Is the apparent support independent, or does it trace back to one source?',
      `${thin.length} candidate(s) have zero or one identifiable non-lead evidence source group.`,
      thin.map(item => item.id)
    ));
  }

  const conflicting = candidates.filter(item => (Array.isArray(item.evidence) ? item.evidence : [])
    .some(evidence => evidence?.conflicting === true || evidence?.status === 'conflicting'));
  if (conflicting.length) {
    challenges.push(challenge(
      'conflicting-evidence', 'major',
      'How should conflicting findings affect the decision?',
      'At least one candidate contains evidence explicitly marked conflicting; the disagreement needs explanation before a confident conclusion.',
      conflicting.map(item => item.id)
    ));
  }

  if (analysis.status === 'incomplete' || analysis.status === 'blocked' || analysis.status === 'not-computable') {
    challenges.push(challenge(
      'uncertainty-analysis-incomplete', 'major',
      'What uncertainty prevents a stable comparison?',
      'The discovery run does not contain a complete uncertainty analysis. A point estimate alone is not enough to establish a robust choice.',
      ['analysis']
    ));
  }

  if (analysis.recommendationFlip === true) {
    challenges.push(challenge(
      'recommendation-sensitive-to-assumptions', 'major',
      'Which assumption causes the recommendation to change?',
      'At least one supplied uncertainty scenario changes the leading option. Resolve decision-sensitive evidence before treating the ranking as stable.',
      ['analysis.recommendationFlip']
    ));
  }

  if (analysis.voi?.status !== 'complete') {
    challenges.push(challenge(
      'value-of-information-unresolved', 'warning',
      'What additional information is worth acquiring before committing?',
      'The run does not contain a complete, explicitly supplied value-of-information assessment.',
      ['analysis.voi']
    ));
  }

  const transferred = Array.isArray(transfer.results) ? transfer.results : [];
  if (transferred.length && Number(promotion.promotedCount || 0) === 0) {
    challenges.push(challenge(
      'transfer-leads-not-local-proof', 'warning',
      'What local validation is required before transferring this approach?',
      'Comparable-jurisdiction examples are discovery leads only; their effects have not been imported as local causal evidence.',
      transferred.map(item => item.city || item.intervention)
    ));
  }

  const operationalBlockers = Array.isArray(operational.blockers) ? operational.blockers : [];
  for (const blocker of operationalBlockers) {
    challenges.push(challenge(
      `operational-gate:${blocker}`, 'blocker',
      'What must be resolved before this decision can safely proceed?',
      `The operational gate explicitly reports: ${blocker}.`,
      ['operational.blockers']
    ));
  }

  if (readiness.complete !== true) {
    const failedChecks = Object.entries(readiness.checks || {}).filter(([, passed]) => passed !== true).map(([name]) => name);
    challenges.push(challenge(
      'production-readiness-incomplete', 'major',
      'Which production-readiness requirements remain open?',
      failedChecks.length ? `Readiness checks remain incomplete: ${failedChecks.join(', ')}.` : 'The production-readiness gate has not certified the decision workflow.',
      failedChecks
    ));
  }

  challenges.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || a.id.localeCompare(b.id));
  const blockingCount = challenges.filter(item => item.blocking).length;
  const majorCount = challenges.filter(item => item.severity === 'major').length;
  const warningCount = challenges.filter(item => item.severity === 'warning').length;
  const payload = { challenges, blockingCount, majorCount, warningCount };
  const challengeHash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');

  return {
    schemaVersion: 'vidik.decision-challenge.v1',
    status: blockingCount ? 'BLOCKED' : majorCount ? 'MATERIAL_CHALLENGES' : warningCount ? 'REVIEW_WARNINGS' : 'NO_RULE_BASED_CHALLENGES',
    reviewRequired: challenges.length > 0,
    recommendationChanged: false,
    recommendationEligibilityChanged: false,
    effectsImported: false,
    challengeCount: challenges.length,
    blockingCount,
    majorCount,
    warningCount,
    challenges,
    challengeHash,
    interpretation: 'This is a deterministic challenge checklist, not proof that a decision is wrong or right. Human review remains required; it does not alter recommendation eligibility.'
  };
}

module.exports = { buildDecisionChallenge, candidateSourceGroups };
