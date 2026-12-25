'use strict';

// Diagnostic-only candidate triage. These flags never remove candidates or weaken
// the production relevance gate; they expose likely scope/type mismatches for review.
function auditCandidate(candidate = {}, { problem = '', geography = '' } = {}) {
  const text = [candidate.name, candidate.canonicalName, candidate.discoveryText, candidate.description]
    .filter(Boolean).join(' ').toLowerCase();
  const target = String(problem).toLowerCase();
  const place = String(geography).toLowerCase();
  const flags = [];
  const isMunicipalWater = /drinking water|water quality/.test(target) && /municipal|city|town/.test(place);
  if (isMunicipalWater && /mineral extraction|oil sands|thermal-electric|manufacturing industr/.test(text)) {
    flags.push('possible-sector-mismatch');
  }
  if (/\b(haiti|united states|england|scotland|australia)\b/.test(text) &&
      /\b(canada|ontario|ottawa)\b/.test(place) &&
      !/\b(canadian|canada|ontario|ottawa)\b/.test(text)) {
    flags.push('possible-geography-mismatch');
  }
  if (/\b(statistics|indicator|percentage|percent|by province|population served|time series|dataset)\b/.test(text)) {
    flags.push('possible-measurement-not-intervention');
  }
  if (/\b(guideline|analytical considerations|surveillance program|monitoring)\b/.test(text)) {
    flags.push('policy-or-monitoring-not-delivery');
  }
  return {
    flags,
    reviewPriority: flags.includes('possible-sector-mismatch') || flags.includes('possible-geography-mismatch')
      ? 'high' : flags.length ? 'medium' : 'unflagged',
    evidenceClass: /\b(evaluation|impact|effectiveness|trial|outcome study)\b/.test(text)
      ? 'possible-evaluation-record' : 'program-or-catalogue-lead',
    note: 'Heuristic triage only; human/source-level verification required.'
  };
}

module.exports = { auditCandidate };
