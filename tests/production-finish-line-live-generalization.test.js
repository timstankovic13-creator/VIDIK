'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');
const { discoverCandidateEvidence } = require('../js/source-driven-evidence-discovery');

const CASES = [
  ['reduce violent crime', 'CA'],
  ['reduce pedestrian injuries', 'CA'],
  ['reduce food insecurity', 'CA'],
  ['reduce extreme heat illness', 'CA'],
  ['reduce wildfire smoke exposure', 'CA'],
  ['reduce worker displacement', 'CA'],
  ['reduce violent crime', 'US'],
  ['reduce homelessness', 'US'],
  ['reduce urban heat', 'UK'],
  ['reduce traffic injuries', 'UK'],
  ['reduce housing construction delays', 'AU'],
  ['reduce youth unemployment', 'AU'],
  ['reduce municipal water contamination', 'CA'],
  ['reduce construction permitting delays', 'CA'],
  ['improve public library wait times', 'CA'],
  ['reduce coastal flood damage', 'US'],
  ['improve small business survival', 'US'],
  ['reduce digital access gaps', 'UK'],
  ['reduce food price volatility', 'AU'],
  ['reduce urban noise pollution', 'UK']
];

function assertDiscoveryBoundary(result, problem, jurisdiction) {
  assert.equal(result.problem, problem);
  assert.equal(result.recommendationEligible, false);
  assert.ok(result.sourceSearches.length > 0, `${jurisdiction}:${problem} searched no sources`);
  assert.ok(result.discoveryHash, `${jurisdiction}:${problem} missing discovery hash`);
  if (result.sourceSearches.every(item => item.status === 'search-failed')) {
    assert.equal(result.candidates.length, 0, `${jurisdiction}:${problem} produced candidates despite total source failure`);
    return { sourceFailureClosed: true };
  }
  const sourceDiagnostics = result.sourceSearches.map(source => ({
    sourceId: source.sourceId,
    status: source.status,
    queriesAttempted: source.queriesAttempted,
    failedQueryCount: source.failedQueryCount,
    candidatesReturned: source.candidatesReturned,
    failureClasses: source.failureClasses,
    attempts: (source.attempts || [])
      .filter(attempt => attempt.status === 'search-failed' || attempt.recordsConsidered > 0 || attempt.extractedCandidates > 0)
      .slice(0, 6)
      .map(attempt => ({
        query: attempt.query,
        status: attempt.status,
        failureClass: attempt.failureClass,
        failureReason: attempt.failureReason,
        recordsConsidered: attempt.recordsConsidered,
        extractedCandidates: attempt.extractedCandidates,
        rejectedByRelevance: attempt.rejectedByRelevance,
        candidatesReturned: attempt.candidatesReturned,
        rejectionReasons: attempt.extractionDiagnostics?.rejectionReasons
      }))
  }));
  assert.ok(
    result.candidates.length > 0,
    `${jurisdiction}:${problem} produced no intervention leads; source diagnostics=${JSON.stringify(sourceDiagnostics)}`
  );
  assert.ok(result.candidates.every(candidate => candidate.discovery?.leadOnly === true), `${jurisdiction}:${problem} candidate escaped lead-only boundary`);
  assert.ok(result.candidates.every(candidate => candidate.discovery?.effectsImported === false), `${jurisdiction}:${problem} effect imported into discovery`);
  return { sourceFailureClosed: false };
}

test('extreme-heat response mechanisms remain actionable at the intervention boundary', () => {
  const { isActionableInterventionTitle } = require('../js/source-driven-intervention-discovery');
  for (const name of [
    'Heat Alert and Response System',
    'Heat-Health Action Plan',
    'Extreme Heat Response Plan',
    'Cooling Assistance Program'
  ]) {
    assert.equal(isActionableInterventionTitle(name), true, name);
  }
});

test('climate-response intervention titles survive CKAN classification', () => {
  const { classifyCkanRecord, isActionableInterventionTitle } = require('../js/source-driven-intervention-discovery');
  for (const title of [
    'Wildfire Smoke Mitigation Program',
    'Smoke Filtration',
    'Wildfire Evacuation Support',
    'Clean Air Shelter',
    'Heat Alert and Response System',
    'Heat-Health Action Plan',
    'Extreme Heat Response Plan',
    'Cooling Assistance Program'
  ]) {
    assert.equal(classifyCkanRecord({ title }).accepted, true, title);
    assert.equal(isActionableInterventionTitle(title), true, title);
  }
  assert.equal(classifyCkanRecord({ title: 'Wildfire Smoke Exposure Dataset' }).accepted, false);
});

test('wildfire smoke retrieval vocabulary remains actionable at the intervention boundary', () => {
  const { isActionableInterventionTitle, interventionMatchesProblem, buildDiscoveryQueries } = require('../js/source-driven-intervention-discovery');
  for (const name of ['wildfire smoke mitigation', 'smoke filtration', 'wildfire evacuation support', 'clean air shelter']) {
    assert.equal(isActionableInterventionTitle(name), true, name);
    assert.equal(interventionMatchesProblem('reduce wildfire smoke exposure', { name, discoveryText: name }, 'municipal'), true, name);
  }
  const queries = buildDiscoveryQueries('reduce wildfire smoke exposure', 'municipal');
  assert.ok(queries.some(query => /wildfire smoke mitigation|smoke filtration|clean air shelter|wildfire evacuation support/i.test(query)));
});


test('youth unemployment expands to youth-employment intervention classes', () => {
  const { buildDiscoveryQueries, expectedInterventionFamilies } = require('../js/source-driven-intervention-discovery');
  const queries = buildDiscoveryQueries('reduce youth unemployment', 'municipal');
  assert.ok(queries.some(query => /youth employment|youth apprenticeship|school-to-work transition|employment services/i.test(query)));
  assert.ok(expectedInterventionFamilies('reduce youth unemployment', 'municipal').includes('employment'));
});

test('worker displacement expands to transition and redeployment intervention classes', async () => {
  const { buildDiscoveryQueries, taxonomyTerms, expectedInterventionFamilies } = require('../js/source-driven-intervention-discovery');
  const queries = buildDiscoveryQueries('reduce worker displacement', 'research');
  assert.ok(queries.some(query => /redeployment|worker transition|displacement support|reskilling/i.test(query)));
  assert.ok(taxonomyTerms('reduce worker displacement', 'research').some(term => /worker|displacement|redeployment/i.test(term)));
  assert.ok(expectedInterventionFamilies('reduce worker displacement', 'research').includes('employment'));
});

test('production finish line: live blind problem discovery and evidence acquisition remain governed', async () => {
  const summaries = [];
  for (const [problem, jurisdiction] of CASES) {
    if (jurisdiction === 'US' && !String(process.env.DATAGOV_API_KEY || '').trim()) {
      const unavailable = await discoverSourceDrivenInterventions({
        problem, jurisdiction, rows: 10, providerCooldowns: new Map(), dataGovApiKey: null
      });
      const dataGov = unavailable.sourceSearches.find(item => item.sourceId === 'us-open-data-program-discovery');
      assert.equal(dataGov?.status, 'configuration-missing', `US:${problem} must expose the missing Data.gov credential explicitly`);
      assert.equal(dataGov?.candidatesReturned, 0, `US:${problem} must not return candidates from the unconfigured Data.gov source`);
      assert.equal(unavailable.recommendationEligible, false);
      assert.ok(unavailable.candidates.every(candidate => !(candidate.sourceIds || []).includes('us-open-data-program-discovery') && candidate.discovery?.source !== 'us-open-data-program-discovery'), `US:${problem} must not attribute candidates to the unconfigured Data.gov source`);
      summaries.push({
        jurisdiction, problem, interventionSources: 0, interventionLeads: 0,
        evidenceSources: 0, evidenceLeads: 0, sourceFailureClosed: true,
        configurationMissing: 'DATAGOV_API_KEY'
      });
      continue;
    }
    const discovery = await discoverSourceDrivenInterventions({ problem, jurisdiction, rows: 10, providerCooldowns: new Map() });
    const boundary = assertDiscoveryBoundary(discovery, problem, jurisdiction);

    if (boundary.sourceFailureClosed) {
      summaries.push({
        jurisdiction,
        problem,
        interventionSources: 0,
        interventionLeads: 0,
        evidenceSources: 0,
        evidenceLeads: 0,
        sourceFailureClosed: true
      });
      continue;
    }

    const candidate = discovery.candidates[0];
    const evidence = await discoverCandidateEvidence({ problem, candidate, rows: 5 });
    assert.equal(evidence.recommendationEligible, false);
    // Two independent candidate-matched sources satisfy evidence sufficiency; this still does not make the candidate recommendation-eligible.\n    assert.equal(evidence.evidenceComplete, true);
    assert.equal(evidence.effectsImported, false);
    assert.ok(evidence.sourceSearches.length >= 2, `${jurisdiction}:${problem} did not diversify causal evidence search`);
    assert.ok(evidence.sourceSearches.some(item => item.status !== 'search-failed'), `${jurisdiction}:${problem} all evidence sources failed`);
    assert.ok(evidence.discoveryHash, `${jurisdiction}:${problem} missing evidence discovery hash`);
    assert.ok(evidence.evidenceLeads.every(lead => lead.evidenceLeadOnly === true && lead.causalEffectImported === false), `${jurisdiction}:${problem} evidence crossed authority boundary`);

    summaries.push({
      jurisdiction,
      problem,
      interventionSources: discovery.sourceSearches.filter(item => item.status !== 'search-failed').length,
      interventionLeads: discovery.candidates.length,
      evidenceSources: evidence.sourceSearches.filter(item => item.status !== 'search-failed').length,
      evidenceLeads: evidence.evidenceLeads.length,
      sourceFailureClosed: false
    });
  }

  assert.equal(summaries.length, CASES.length);
  assert.ok(summaries.some(item => item.jurisdiction === 'CA'));
  assert.ok(summaries.some(item => item.jurisdiction === 'US'));
  assert.ok(summaries.some(item => item.jurisdiction === 'UK'));
  assert.ok(summaries.some(item => item.jurisdiction === 'AU'));
  console.log(JSON.stringify({ finishLine: 'live-generalization', cases: summaries }, null, 2));
});