'use strict';

module.exports = function extractAtoms({ passages = [], sourceId } = {}) {
  return passages.map((passage, index) => ({
    id: sourceId + ':P' + (index + 1), sourceId,
    passage: String(passage.text || ''),
    intervention: passage.intervention || null,
    claimType: passage.claimType || 'unspecified',
    evidenceTier: passage.evidenceTier || 'source-passage',
    comparator: passage.comparator || null,
    outcome: passage.outcome || null,
    outcomeMeasure: passage.outcomeMeasure || null,
    measurementMethod: passage.measurementMethod || null,
    effectEstimate: passage.effectEstimate ?? null,
    effectSize: passage.effectSize ?? null,
    uncertainty: passage.uncertainty || null,
    population: passage.population || null,
    setting: passage.setting || null,
    implementationConditions: passage.implementationConditions || null,
    design: passage.design || null,
    studyDesign: passage.studyDesign || null,
    sampleSize: passage.sampleSize ?? null,
    followUpPeriod: passage.followUpPeriod || null,
    cost: passage.cost ?? null,
    costEstimate: passage.costEstimate ?? null,
    limitations: passage.limitations || null,
    sourceQuality: passage.sourceQuality || null,
    provenance: { locator: passage.locator || null, url: passage.url || null },
    verificationStatus: 'unverified'
  })).filter(atom => atom.passage.trim());
};
