'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');
const { discoverCandidateUniverseEvidence } = require('../js/source-driven-evidence-discovery');

async function probeFemaEndpoint(url, collectionName) {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'VIDIK-source-contract-diagnostic/1.0' },
      signal: AbortSignal.timeout(15000)
    });
    const body = await response.text();
    let payload = null;
    try { payload = JSON.parse(body); } catch (_) {}
    const records = Array.isArray(payload?.[collectionName]) ? payload[collectionName] : [];
    return {
      url,
      status: response.status,
      collectionName,
      recordsReturned: records.length,
      recordKeys: records[0] && typeof records[0] === 'object' ? Object.keys(records[0]).sort() : [],
      activitySamples: records.slice(0, 2).map(row => ({
        program: row.program || null,
        programArea: row.programArea || null,
        projectType: row.projectType || null,
        primaryActivity: row.primaryActivity || null,
        projectTitle: row.projectTitle || null,
        subapplicationName: row.subapplicationName || null
      }))
    };
  } catch (error) {
    return { url, collectionName, error: error?.message || String(error) };
  }
}

test('diagnostic: isolate flood intervention discovery from bounded evidence retrieval', { timeout: 8 * 60 * 1000 }, async () => {
  const problem = 'reduce flood damage';
  const started = Date.now();
  const discovery = await discoverSourceDrivenInterventions({
    problem,
    jurisdiction: 'US',
    workspace: 'municipal',
    rows: 5
  });
  const discoveryMs = Date.now() - started;
  const femaEndpointProbes = await Promise.all([
    probeFemaEndpoint('https://www.fema.gov/api/open/v2/HmaSubapplications?%24top=2', 'HmaSubapplications'),
    probeFemaEndpoint('https://www.fema.gov/api/open/v1/HmaSubapplicationsProjectSiteInventories?%24top=2', 'HmaSubapplicationsProjectSiteInventories')
  ]);
  const candidates = (discovery.candidates || []).slice(0, 1);
  assert.ok(candidates.length > 0, 'flood intervention discovery returned no candidates');
  const evidenceStarted = Date.now();
  const evidence = await discoverCandidateUniverseEvidence({
    problem,
    candidates,
    rows: 3,
    maxCandidates: 1,
    maxQueriesPerSource: 3
  });
  const evidenceMs = Date.now() - evidenceStarted;
  const candidateEvidence = evidence.candidateEvidence[0];
  console.log(JSON.stringify({
    diagnostic: 'flood-evidence-isolation',
    discoveryMs,
    femaEndpointProbes,
    evidenceMs,
    candidateCount: discovery.candidates.length,
    candidateNames: discovery.candidates.map(candidate => candidate.name),
    discoveryState: discovery.interventionUniverse?.stoppingReason || null,
    missingFamilies: discovery.interventionUniverse?.missingInterventionFamilies || [],
    missingClasses: discovery.interventionUniverse?.missingInterventionClasses || [],
    interventionSources: (discovery.sourceSearches || []).map(source => ({
      sourceId: source.sourceId,
      attempts: (source.attempts || []).map(attempt => ({
        query: attempt.query,
        status: attempt.status,
        failureReason: attempt.failureReason || null,
        failureStatus: attempt.failureStatus ?? null,
        extractedCandidates: attempt.extractedCandidates || 0,
        candidatesReturned: attempt.candidatesReturned || 0,
        recordsConsidered: attempt.recordsConsidered || 0,
        requestedUrl: attempt.provenance?.requestedUrl || attempt.requestedUrl || null,
        primaryUrl: attempt.primaryUrl || null,
        femaAttempts: attempt.femaAttempts || null,
        extractionDiagnostics: attempt.extractionDiagnostics || null
      }))
    })),
    sampledCandidate: candidates[0].name,
    queryLimitPerSource: 3,
    sourceDiagnostics: candidateEvidence.sourceDiagnostics,
    sourceSearches: candidateEvidence.sourceSearches.map(search => ({
      sourceId: search.sourceId,
      status: search.status,
      query: search.query,
      failureReason: search.failureReason || null,
      retryAfterMs: search.retryAfterMs ?? null,
      candidateLeads: search.candidatesReturned
    })),
    evidenceComplete: candidateEvidence.evidenceComplete
  }, null, 2));
  assert.equal(evidence.recommendationEligible, false);
  assert.equal(evidence.effectsImported, false);
});
