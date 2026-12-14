'use strict';

// Diagnostic-only audit. It records public catalogue responses and existing
// discovery-stage decisions; it does not alter production discovery behavior.
const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverSourceDrivenInterventions } = require('../js/source-driven-intervention-discovery');

const CASES = [
  ['municipal', 'CA', 'reduce construction permitting delays'],
  ['business', 'CA', 'reduce energy costs'],
  ['business', 'UK', 'improve hiring success'],
  ['community', 'CA', 'reduce social isolation among seniors'],
  ['research', 'UK', 'evaluate ways to reduce hospital waiting times'],
  ['enterprise', 'UK', 'reduce regulatory compliance delays'],
  ['enterprise', 'AU', 'improve emergency response coordination'],
  ['enterprise', 'CA', 'reduce accessibility barriers in digital services'],
  ['municipal', 'CA', 'reduce food insecurity'],
  ['community', 'AU', 'improve rural healthcare access']
];

function compactRecord(row) {
  return {
    title: String(row?.title || row?.name || '').slice(0, 240),
    description: String(row?.description || row?.notes || '').replace(/\\s+/g, ' ').slice(0, 700),
    tags: Array.isArray(row?.tags) ? row.tags.slice(0, 8).map(tag => String(tag?.display_name || tag?.name || tag).slice(0, 100)) : [],
    id: row?.id || row?.doi || row?.link || null,
    abstract: (() => {
      const index = row?.abstract_inverted_index;
      if (!index || typeof index !== 'object') return '';
      const tokens = [];
      for (const [word, positions] of Object.entries(index)) {
        if (Array.isArray(positions)) for (const position of positions) tokens.push([position, word]);
      }
      return tokens.sort((a, b) => a[0] - b[0]).map(item => item[1]).join(' ').slice(0, 1400);
    })()
  };
}

test('10-problem discovery audit preserves real source records and existing stage decisions', async () => {
  const captured = [];
  const results = [];

  for (const [workspace, jurisdiction, problem] of CASES) {
    const fetchImpl = async (input, init) => {
      const response = await fetch(input, init);
      let query = '';
      let host = '';
      try {
        const url = new URL(typeof input === 'string' ? input : input.url);
        query = url.searchParams.get('q') || url.searchParams.get('search') || url.searchParams.get('query') || url.searchParams.get('query.bibliographic') || '';
        host = url.hostname;
      } catch {}
      if (response.ok) {
        try {
          const payload = await response.clone().json();
          const rows = Array.isArray(payload?.result?.results)
            ? payload.result.results
            : (Array.isArray(payload?.results) ? payload.results : []);
          captured.push({
            problem, query, host, status: response.status,
            records: rows.map(compactRecord).filter(row => row.title || row.description).slice(0, 8)
          });
        } catch {}
      } else {
        captured.push({ problem, query, host, status: response.status, records: [] });
      }
      return response;
    };

    const discovery = await discoverSourceDrivenInterventions({
      problem, jurisdiction, workspace, rows: 5, fetchImpl
    });
    assert.equal(discovery.problem, problem);
    assert.equal(discovery.recommendationEligible, false);

    const sourceDecisions = (discovery.sourceSearches || []).map(source => ({
      sourceId: source.sourceId,
      status: source.status,
      failedQueryCount: source.failedQueryCount,
      failureClasses: source.failureClasses,
      attempts: (source.attempts || []).map(attempt => ({
        query: attempt.query,
        queryLayer: attempt.queryLayer || null,
        queryPhase: attempt.queryPhase || null,
        status: attempt.status,
        recordsConsidered: attempt.recordsConsidered || 0,
        extractedCandidates: attempt.extractedCandidates || 0,
        rejectedByRelevance: attempt.rejectedByRelevance || 0,
        extractionRejections: attempt.extractionDiagnostics?.rejectionReasons || {},
        candidatesReturned: attempt.candidatesReturned || 0,
        failureClass: attempt.failureClass || null,
        failureReason: attempt.failureReason || null,
        // Same-query responses from all selected public catalogues are shown
        // with host labels so the record-to-decision trail remains inspectable.
        returnedRecords: captured
          .filter(batch => batch.problem === problem && batch.query === attempt.query)
          .flatMap(batch => batch.records.map(record => ({ host: batch.host, ...record })))
          .slice(0, 16)
      }))
    }));

    results.push({
      workspace, jurisdiction, problem,
      candidateCount: discovery.candidates.length,
      candidates: discovery.candidates.map(candidate => ({
        name: candidate.name,
        families: candidate.interventionFamily,
        discoverySource: candidate.discovery?.source,
        classification: candidate.discovery?.classification,
        extraction: candidate.discovery?.extraction || null,
        externalId: candidate.discovery?.externalId || null,
        provenance: (candidate.discovery?.provenance || []).map(item => ({
          discoveryQuery: item.discoveryQuery || null,
          relevanceStatus: item.relevanceStatus || null,
          sourceId: item.sourceId || null
        })),
        discoveryText: String(candidate.discoveryText || '').slice(0, 1200)
      })),
      expectedFamilies: discovery.interventionUniverse.expectedInterventionFamilies,
      observedFamilies: discovery.interventionUniverse.observedInterventionFamilies,
      missingFamilies: discovery.interventionUniverse.missingInterventionFamilies,
      missingClasses: discovery.interventionUniverse.missingInterventionClasses,
      sourceDecisions
    });
  }

  console.log(JSON.stringify({
    audit: 'VIDIK ten-problem source-record and stage-loss audit',
    cases: results.length,
    capturedSuccessfulOrFailedResponses: captured.length,
    recordsCaptured: captured.reduce((sum, batch) => sum + batch.records.length, 0),
    results
  }, null, 2));
});
