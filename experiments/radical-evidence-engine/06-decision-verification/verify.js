'use strict';

const REQUIRED_CHECKS = Object.freeze([
  'effect magnitude', 'population fit', 'implementation conditions', 'cost',
  'counter-evidence', 'study design', 'outcome measurement', 'independent corroboration'
]);

function verifyClaims({ claims = [], evidenceAtoms = [] } = {}) {
  const atomsById = new Map(evidenceAtoms.map(atom => [atom.id, atom]));
  return claims.map((claim, index) => {
    const refs = Array.isArray(claim.supportingEvidence) ? claim.supportingEvidence : [];
    const matched = refs.map(ref => typeof ref === 'string' ? atomsById.get(ref) : ref).filter(Boolean);
    const checked = new Set(Array.isArray(claim.checked) ? claim.checked : []);
    const distinctSources = new Set(matched.map(atom => atom.sourceId).filter(Boolean));
    const has = field => matched.some(atom => atom[field] !== null && atom[field] !== undefined && atom[field] !== '');
    const missing = REQUIRED_CHECKS.filter(check => {
      if (checked.has(check)) return false;
      if (check === 'effect magnitude') return has('effectEstimate') || has('effectSize');
      if (check === 'population fit') return has('population');
      if (check === 'implementation conditions') return has('implementationConditions') || has('setting');
      if (check === 'cost') return has('cost') || has('costEstimate');
      if (check === 'counter-evidence') return Array.isArray(claim.contradictingEvidence) && claim.contradictingEvidence.length > 0;
      if (check === 'study design') return has('design') || has('studyDesign');
      if (check === 'outcome measurement') return has('outcome') && (has('outcomeMeasure') || has('measurementMethod'));
      if (check === 'independent corroboration') return distinctSources.size >= 2;
      return false;
    });
    const provenanceComplete = matched.length > 0 && matched.every(atom => Boolean(atom.sourceId && atom.passage && (atom.provenance?.locator || atom.provenance?.url)));
    const hasEvidencePassage = matched.some(atom => atom.evidenceTier !== 'discovery-lead');
    const verified = claim.independentVerification === true && hasEvidencePassage && provenanceComplete && distinctSources.size >= 2 && missing.length === 0;
    const hasMeasuredEffects = matched.some(atom =>
      atom.evidenceTier !== 'discovery-lead' &&
      atom.outcome !== null && atom.outcome !== undefined && atom.outcome !== '' &&
      (atom.effectEstimate !== null && atom.effectEstimate !== undefined && atom.effectEstimate !== '' ||
        atom.effectSize !== null && atom.effectSize !== undefined && atom.effectSize !== '') &&
      (atom.design !== null && atom.design !== undefined && atom.design !== '' ||
        atom.studyDesign !== null && atom.studyDesign !== undefined && atom.studyDesign !== '')
    );
    const evidenceStatus = verified ? 'verified' : (hasMeasuredEffects && provenanceComplete ? 'supported' : 'potential');
    const sourceJurisdictions = Array.isArray(claim.sourceJurisdictions) ? claim.sourceJurisdictions : [];
    const targetJurisdiction = claim.targetJurisdiction || null;
    return {
      id: 'VC-' + (index + 1), claim: claim.text, supportingEvidence: refs,
      matchedEvidenceCount: matched.length, contradictingEvidence: claim.contradictingEvidence || [],
      targetJurisdiction, sourceJurisdictions,
      transferability: !targetJurisdiction || !sourceJurisdictions.length ? 'unassessed'
        : sourceJurisdictions.every(value => value === targetJurisdiction) ? 'same-jurisdiction'
        : 'cross-jurisdiction-review-required',
      status: verified ? 'verified' : refs.length ? 'needs-independent-verification' : 'unsupported',
      evidenceStatus, independentSourceCount: distinctSources.size, provenanceComplete, missing
    };
  });
}
module.exports = verifyClaims;
