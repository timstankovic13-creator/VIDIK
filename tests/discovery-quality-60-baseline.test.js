'use strict';
// Explicitly require all 60 benchmark cases to finish; incomplete runs are not certification.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProviderRequestSlot } = require('../js/data-acquisition');
const {
  createDiscoveryAcquisitionBudget,
  discoverSourceDrivenInterventions,
  taxonomyTerms,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');
const { discoverCandidateUniverseEvidence } = require('../js/source-driven-evidence-discovery');

// Match production's pool-aware Crossref policy: public access is single-flight;
// a configured mailto uses the polite pool's bounded three-request concurrency.
const sharedDiscoveryAcquisitionBudget = createDiscoveryAcquisitionBudget();
const providerQueueEvents = [];
const sharedProviderRequestSlot = createProviderRequestSlot({ onEvent: event => { if (providerQueueEvents.length < 20000) providerQueueEvents.push(event); } });
const providerQueueDiagnostics = {
  requests: 0,
  acquired: 0,
  abortedWhileWaiting: 0,
  totalAcquiredWaitMs: 0,
  totalAbortedWaitMs: 0,
  byHost: {},
  bySource: {},
  byCase: {}
};

function createAbortableProviderRequestSlot(signal, caseContext) {
  const slot = async (source, url) => {
    const host = new URL(url).hostname;
    const startedAt = Date.now();
    providerQueueDiagnostics.requests += 1;
    const hostStats = providerQueueDiagnostics.byHost[host] || (providerQueueDiagnostics.byHost[host] = {
      requests: 0, acquired: 0, abortedWhileWaiting: 0, acquiredWaitMs: 0, abortedWaitMs: 0
    });
    hostStats.requests += 1;
    const sourceId = source?.sourceId || 'unknown-source';
    const bySource = providerQueueDiagnostics.bySource[sourceId] || (providerQueueDiagnostics.bySource[sourceId] = { requests: 0, acquired: 0, abortedWhileWaiting: 0, acquiredWaitMs: 0, abortedWaitMs: 0 });
    bySource.requests += 1;
    const caseKey = caseContext ? `${caseContext.index + 1}/60 ${caseContext.workspace}/${caseContext.jurisdiction}: ${caseContext.problem}` : 'unattributed';
    const byCase = providerQueueDiagnostics.byCase[caseKey] || (providerQueueDiagnostics.byCase[caseKey] = { requests: 0, acquired: 0, abortedWhileWaiting: 0, acquiredWaitMs: 0, abortedWaitMs: 0, bySource: {} });
    byCase.requests += 1;
    const caseSource = byCase.bySource[sourceId] || (byCase.bySource[sourceId] = { requests: 0, acquired: 0, abortedWhileWaiting: 0, acquiredWaitMs: 0, abortedWaitMs: 0 });
    caseSource.requests += 1;
    const slotPromise = sharedProviderRequestSlot(source, url, signal).then(release => {
      const waitMs = Date.now() - startedAt;
      providerQueueDiagnostics.acquired += 1;
      providerQueueDiagnostics.totalAcquiredWaitMs += waitMs;
      hostStats.acquired += 1;
      hostStats.acquiredWaitMs += waitMs;
      bySource.acquired += 1; bySource.acquiredWaitMs += waitMs;
      byCase.acquired += 1; byCase.acquiredWaitMs += waitMs;
      caseSource.acquired += 1; caseSource.acquiredWaitMs += waitMs;
      return release;
    });
    if (signal.aborted) {
      slotPromise.then(release => release()).catch(() => {});
      throw signal.reason || new Error('discovery-test-aborted');
    }
    let onAbort;
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason || new Error('discovery-test-aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([slotPromise, aborted]);
    } catch (error) {
      if (signal.aborted) {
        const waitMs = Date.now() - startedAt;
        providerQueueDiagnostics.abortedWhileWaiting += 1;
        providerQueueDiagnostics.totalAbortedWaitMs += waitMs;
        hostStats.abortedWhileWaiting += 1;
        hostStats.abortedWaitMs += waitMs;
        bySource.abortedWhileWaiting += 1; bySource.abortedWaitMs += waitMs;
        byCase.abortedWhileWaiting += 1; byCase.abortedWaitMs += waitMs;
        caseSource.abortedWhileWaiting += 1; caseSource.abortedWaitMs += waitMs;
        slotPromise.then(release => release()).catch(() => {});
      }
      throw error;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };
  // Preserve the provider queue's host-level cooldown drain through this
  // per-case signal/diagnostic wrapper. Without this forwarding, a 429 would
  // leave every already-queued case waiting to discover the shared cooldown.
  slot.cancelQueued = (...args) => sharedProviderRequestSlot.cancelQueued?.(...args) || 0;
  return slot;
}

// Keep one fetch function identity across all 60 cases so provider cooldowns
// are shared exactly as they are in production. Per-case AbortSignals are
// passed separately through discovery into data-acquisition.retrieve().


const BASELINE_60 = [
  ['municipal','CA','reduce violent crime'],
  ['municipal','CA','reduce pedestrian injuries'],
  ['municipal','CA','reduce emergency department overcrowding'],
  ['municipal','CA','reduce homelessness'],
  ['municipal','CA','reduce food insecurity'],
  ['municipal','CA','reduce extreme heat illness'],
  ['municipal','CA','reduce wildfire smoke exposure'],
  ['municipal','CA','reduce traffic congestion'],
  ['municipal','CA','reduce construction permitting delays'],
  ['municipal','CA','reduce residential energy burden'],
  ['municipal','CA','reduce opioid overdose deaths'],
  ['municipal','CA','improve access to affordable childcare'],
  ['municipal','US','reduce gun violence'],
  ['municipal','US','reduce school absenteeism'],
  ['municipal','US','reduce flood damage'],
  ['municipal','US','improve transit reliability'],
  ['municipal','US','reduce eviction filings'],
  ['municipal','UK','reduce rough sleeping'],
  ['municipal','UK','reduce air pollution'],
  ['municipal','AU','reduce bushfire smoke exposure'],
  ['business','US','improve small business survival'],
  ['business','US','reduce customer churn'],
  ['business','US','reduce employee turnover'],
  ['business','US','reduce workplace injuries'],
  ['business','CA','reduce supply chain disruption'],
  ['business','CA','reduce energy costs'],
  ['business','UK','improve hiring success'],
  ['business','AU','reduce delivery delays'],
  ['business','US','increase employee training completion'],
  ['business','CA','improve accessibility for customers with disabilities'],
  ['community','CA','improve food access'],
  ['community','CA','reduce social isolation among seniors'],
  ['community','CA','improve newcomer employment'],
  ['community','CA','increase access to affordable housing'],
  ['community','US','reduce youth violence'],
  ['community','US','improve disaster preparedness'],
  ['community','US','reduce heat exposure'],
  ['community','UK','improve mental health service access'],
  ['community','AU','reduce wildfire evacuation barriers'],
  ['community','AU','improve rural healthcare access'],
  ['research','UK','evaluate interventions to reduce homelessness'],
  ['research','UK','evaluate ways to reduce hospital waiting times'],
  ['research','UK','evaluate interventions for food insecurity'],
  ['research','UK','study effective heat-health interventions'],
  ['research','US','study interventions to reduce pedestrian injuries'],
  ['research','US','study workforce displacement from automation'],
  ['research','CA','study interventions for opioid overdose prevention'],
  ['research','CA','study energy poverty interventions'],
  ['research','AU','study wildfire smoke mitigation'],
  ['research','AU','study interventions to improve rural mobility'],
  ['enterprise','US','reduce digital access gaps'],
  ['enterprise','US','reduce cybersecurity incident risk'],
  ['enterprise','US','reduce procurement cycle time'],
  ['enterprise','CA','reduce employee burnout'],
  ['enterprise','CA','improve remote service delivery'],
  ['enterprise','UK','reduce regulatory compliance delays'],
  ['enterprise','UK','improve data governance'],
  ['enterprise','AU','reduce infrastructure maintenance backlog'],
  ['enterprise','AU','improve emergency response coordination'],
  ['enterprise','CA','reduce accessibility barriers in digital services']
];

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function runWorker() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runWorker()));
  return results;
}

// Keep the canonical battery at four concurrent cases: eight simultaneous cases
// create an artificial Crossref request queue that can exceed each case's 4-minute
// deadline, unlike normal single-decision production traffic. All 60 cases and every
// per-case quality assertion remain mandatory; only benchmark contention is bounded.
test('VIDIK DISCOVERY QUALITY BASELINE: canonical 60-problem battery after integrated discovery work', { concurrency: 4, timeout: 25 * 60 * 1000 }, async (t) => {
  const results = await mapWithConcurrency(BASELINE_60, 4, async ([workspace, jurisdiction, problem], index) => {
    let result;
    await t.test(`case ${index + 1}/60 — ${workspace}/${jurisdiction}: ${problem}`, { timeout: 4 * 60 * 1000 }, async (caseTest) => {
      const fetchImpl = globalThis.fetch;
      const providerRequestSlot = createAbortableProviderRequestSlot(caseTest.signal, { index, workspace, jurisdiction, problem });
      assert.equal(typeof providerRequestSlot.cancelQueued, 'function', 'case-scoped provider wrapper must forward host cooldown queue draining');
      result = await (async () => {
    const discovery = await discoverSourceDrivenInterventions({ problem, jurisdiction, workspace, rows: 5, fetchImpl, providerRequestSlot, signal: caseTest.signal, acquisitionBudget: sharedDiscoveryAcquisitionBudget, caseKey: `${workspace}|${jurisdiction}|${problem}`, onDiagnosticEvent: event => console.log('VIDIK_PROVIDER_TRACE=' + JSON.stringify({ case: index + 1, workspace, jurisdiction, problem, ...event })) });
    assert.equal(discovery.problem, problem);
    assert.ok(discovery.discoveryHash, workspace + ': missing discovery hash for ' + problem);
    assert.ok(discovery.sourceSearches.length > 0, workspace + ': no source searches for ' + problem);
    assert.equal(discovery.interventionUniverse.recommendationEligible, false);

    const candidates = discovery.candidates || [];
    assert.ok(candidates.every(candidate => candidate.discovery?.leadOnly === true));
    assert.ok(candidates.every(candidate => candidate.discovery?.effectsImported === false));

    const relevant = candidates.filter(candidate => interventionMatchesProblem(problem, candidate, workspace));
    const actionable = candidates.filter(candidate => isActionableInterventionTitle(candidate.name, candidate.discoveryText));
    const expectedTerms = taxonomyTerms(problem, workspace).map(term => term.toLowerCase());
    const expectedClassHits = candidates.filter(candidate =>
      expectedTerms.some(term => String(candidate.name + ' ' + candidate.discoveryText).toLowerCase().includes(term))
    ).length;
    const families = new Set(candidates.flatMap(candidate => candidate.interventionFamily || []));
    const expectedFamilies = expectedInterventionFamilies(problem, workspace);
    const expectedFamilyHits = expectedFamilies.filter(family => families.has(family));

    // Keep the 60-case discovery sweep broad, but reserve expensive live evidence-depth
    // retrieval for a fixed, stratified 12-case sample. This preserves strict evidence
    // boundary assertions without multiplying provider traffic across all 60 cases.
    const EVIDENCE_DEPTH_SAMPLE = new Set([0, 4, 8, 12, 14, 18, 20, 26, 31, 35, 41, 50]);
    let evidence = null;
    if (candidates.length && EVIDENCE_DEPTH_SAMPLE.has(index)) {
      evidence = await discoverCandidateUniverseEvidence({
        problem,
        candidates,
        rows: 3,
        maxCandidates: 2,
        fetchImpl,
        providerRequestSlot,
        signal: caseTest.signal
      });
      assert.equal(evidence.recommendationEligible, false);
      assert.equal(evidence.effectsImported, false);
      assert.ok(evidence.candidateEvidence.every(result => result.sourceSearches.length >= 2));
      assert.ok(evidence.candidateEvidence.every(result =>
        result.evidenceLeads.every(lead => lead.evidenceLeadOnly === true && lead.causalEffectImported === false)
      ));
    }

    const relevanceRatio = candidates.length ? relevant.length / candidates.length : 0;
    const evidenceResults = evidence?.candidateEvidence || [];
    const evidenceCompleteCandidate = evidenceResults.find(
      result => evidenceSufficiencyCount(result) >= 2
    );
    const independentEvidenceSources = evidenceCompleteCandidate
      ? evidenceSufficiencyCount(evidenceCompleteCandidate)
      : 0;
    const evidenceLeads = evidenceResults.reduce(
      (count, result) => count + (result.evidenceLeads?.length || 0), 0
    );

    let grade = 'BLOCKED';
    if (
      candidates.length > 0 &&
      actionable.length === candidates.length &&
      relevanceRatio >= 0.5 &&
      expectedClassHits > 0 &&
      families.size >= 2
    ) {
      grade = 'STRONG';
    } else if (candidates.length > 0 && relevant.length > 0) {
      grade = 'USEFUL-INCOMPLETE';
    }

    return {
      workspace,
      jurisdiction,
      problem,
      candidateCount: candidates.length,
      actionableCount: actionable.length,
      relevantCount: relevant.length,
      relevanceRatio: Number(relevanceRatio.toFixed(2)),
      expectedClassHits,
      expectedFamilyHits: expectedFamilyHits.length,
      expectedFamilyCoverage: expectedFamilies.length
        ? Number((expectedFamilyHits.length / expectedFamilies.length).toFixed(2))
        : 1,
      interventionFamilies: [...families],
      evidenceLeads,
      independentEvidenceSources,
      evidenceDepthSampled: EVIDENCE_DEPTH_SAMPLE.has(index),
      evidenceComplete: evidence?.evidenceComplete ?? false,
      evidenceDiagnostics: evidenceResults.map(result => ({
        candidateId: result.candidateId,
        candidateName: candidates.find(candidate => candidate.id === result.candidateId)?.name || null,
        sufficiency: result.evidenceSufficiency ? {
          sourceCount: result.evidenceSufficiency.sourceCount,
          usableSourceCount: result.evidenceSufficiency.usableSourceCount,
          failedSourceCount: result.evidenceSufficiency.failedSourceCount,
          independentSourceCount: result.evidenceSufficiency.independentSourceCount,
          independentSourceFamilyCount: result.evidenceSufficiency.independentSourceFamilyCount,
          causalSourceCount: result.evidenceSufficiency.causalSourceCount,
          leadCount: result.evidenceSufficiency.leadCount,
          stoppingReason: result.evidenceSufficiency.stoppingReason
        } : null,
        sources: Object.entries(result.sourceDiagnostics || {}).map(([sourceId, diagnostic]) => ({
          sourceId,
          sourceFamily: diagnostic.sourceFamily,
          sourceRole: diagnostic.sourceRole,
          attempted: diagnostic.attempted,
          failed: diagnostic.failed,
          rawLeads: diagnostic.rawLeads,
          uniqueLeads: diagnostic.uniqueLeads,
          candidateMatches: diagnostic.candidateMatches,
          duplicatesMerged: diagnostic.duplicatesMerged,
          sharedAcrossProviders: diagnostic.sharedAcrossProviders
        }))
      })),
      productionRelevanceRatio: Number((
        candidates.length
          ? relevant.length / candidates.length
          : 0
      ).toFixed(2)),
      candidateQualityDefects: candidates.filter(
        candidate => !isActionableInterventionTitle(candidate.name, candidate.discoveryText)
      ).length,
      nonActionableCandidateDetails: candidates
        .filter(candidate => !isActionableInterventionTitle(candidate.name, candidate.discoveryText))
        .map(candidate => ({
          name: candidate.name,
          source: candidate.discovery?.source || null,
          classificationBasis: candidate.discovery?.classification?.basis || null,
          discoveryText: String(candidate.discoveryText || '').slice(0, 240)
        })),
      topCandidates: candidates.slice(0, 5).map(candidate => candidate.name),
      grade,
      discoveryState: discovery.interventionUniverse.stoppingReason,
      sourceFailureCount: (discovery.sourceSearches || []).reduce((sum, source) => sum + (source.failedQueryCount || 0), 0),
      sourceEmptyCount: (discovery.sourceSearches || []).reduce((sum, source) => sum + (source.attempts || []).filter(attempt => attempt.status === 'searched-empty').length, 0),
      sourceSearchCount: discovery.sourceSearches?.length || 0,
      queryLayers: [...new Set((discovery.sourceSearches || []).flatMap(source => (source.attempts || []).map(attempt => attempt.queryLayer).filter(Boolean)))],
      attemptedQueries: (discovery.sourceSearches || []).reduce((sum, source) => sum + (source.queriesAttempted || 0), 0),
      sourceSearchDiagnostics: (discovery.sourceSearches || []).map(source => ({
        sourceId: source.sourceId,
        status: source.status,
        recordsConsidered: source.recordsConsidered || 0,
        extractedCandidates: source.extractedCandidates || 0,
        extractionRejectedRecords: source.extractionRejectedRecords || 0,
        rejectedByRelevance: source.rejectedByRelevance || 0,
        queriesWithRecordsButNoCandidates: source.queriesWithRecordsButNoCandidates || 0,
        queriesAttempted: source.queriesAttempted || 0,
        failedQueryCount: source.failedQueryCount || 0,
        failureClasses: source.failureClasses || {},
        failureStages: source.failureStages || {},
        missingFamilies: source.missingFamilies || [],
        attempts: (source.attempts || []).map(attempt => ({
          query: attempt.query,
          queryLayer: attempt.queryLayer || null,
          status: attempt.status,
          candidatesReturned: attempt.candidatesReturned || 0,
          recordsConsidered: attempt.recordsConsidered || 0,
          extractedCandidates: attempt.extractedCandidates || 0,
          rejectedByRelevance: attempt.rejectedByRelevance || 0,
          licenseRejectedRecords: attempt.licenseRejectedRecords || 0,
          extractionDiagnostics: attempt.extractionDiagnostics || null,
          rejectedCandidateSamples: (attempt.rejectedCandidateSamples || []).slice(0, 3),
          failureReason: attempt.failureReason || null,
          failureStatus: attempt.failureStatus || null,
          failureClass: attempt.failureClass || null,
          failureStage: attempt.failureStage || null,
          providerReason: attempt.providerReason || null,
          retryAfterMs: attempt.retryAfterMs ?? null
        }))
      })),
      missingFamilies: discovery.interventionUniverse.missingInterventionFamilies || [],
      missingClasses: discovery.interventionUniverse.missingInterventionClasses || [],
      femaExtractionDiagnostics: (discovery.sourceSearches || [])
        .filter(source => source.sourceId === 'fema-hma-projects')
        .flatMap(source => (source.attempts || []).map(attempt => ({
          query: attempt.query,
          status: attempt.status,
          recordsConsidered: attempt.recordsConsidered || 0,
          extractedCandidates: attempt.extractedCandidates || 0,
          rejectedByRelevance: attempt.rejectedByRelevance || 0,
          candidatesReturned: attempt.candidatesReturned || 0,
          extractionDiagnostics: attempt.extractionDiagnostics || null,
          failureReason: attempt.failureReason || null,
          failureClass: attempt.failureClass || null,
          failureStage: attempt.failureStage || null,
          failureStatus: attempt.failureStatus || null,
          providerReason: attempt.providerReason || null,
          retryAfterMs: attempt.retryAfterMs ?? null,
          terminal: attempt.terminal ?? false,
          pagesFetched: attempt.pagesFetched || 0,
          paginationComplete: attempt.paginationComplete ?? null,
          requestedUrl: attempt.provenance?.requestedUrl || attempt.requestedUrl || null,
          primaryUrl: attempt.primaryUrl || null,
          femaAttempts: attempt.femaAttempts || null
        })))
      };
      })();
    });
    // A timed-out/failed nested case has no result object. Preserve the case in
    // the report instead of crashing later while reading result.grade.
    return result || {
      workspace,
      jurisdiction,
      problem,
      resultStatus: 'NO-RESULT',
      grade: 'NO-RESULT',
      candidateCount: 0,
      actionableCount: 0,
      relevantCount: 0,
      relevanceRatio: 0,
      expectedClassHits: 0,
      expectedFamilyHits: 0,
      expectedFamilyCoverage: 0,
      interventionFamilies: [],
      evidenceLeads: 0,
      independentEvidenceSources: 0,
      evidenceDepthSampled: false,
      evidenceComplete: false,
      productionRelevanceRatio: 0,
      candidateQualityDefects: 0,
      topCandidates: [],
      discoveryState: 'case-did-not-return-result',
      sourceFailureCount: 0,
      sourceEmptyCount: 0,
      sourceSearchCount: 0,
      queryLayers: [],
      attemptedQueries: 0,
      missingFamilies: [],
      missingClasses: [],
      femaExtractionDiagnostics: [],
      sourceSearchDiagnostics: []
    };
  });

  const gradeCounts = Object.fromEntries(
    ['STRONG', 'USEFUL-INCOMPLETE', 'BLOCKED', 'NO-RESULT'].map(grade => [
      grade,
      results.filter(result => result.grade === grade).length
    ])
  );
  const repeatedProviderQueries = new Map();
  for (const result of results) {
    for (const source of result.sourceSearchDiagnostics || []) {
      for (const attempt of source.attempts || []) {
        if (!attempt.query) continue;
        const key = source.sourceId + '::' + String(attempt.query).trim().replace(/\s+/g, ' ').toLowerCase();
        const item = repeatedProviderQueries.get(key) || {
          sourceId: source.sourceId, query: String(attempt.query).trim().replace(/\s+/g, ' '),
          caseCount: 0, cases: []
        };
        if (!item.cases.includes(result.problem)) {
          item.caseCount += 1;
          item.cases.push(result.problem);
        }
        repeatedProviderQueries.set(key, item);
      }
    }
  }
  console.log(JSON.stringify({
    battery: 'VIDIK repeated provider queries across problem cases',
    repeatedQueries: [...repeatedProviderQueries.values()]
      .filter(item => item.caseCount > 1)
      .sort((a, b) => b.caseCount - a.caseCount)
      .slice(0, 40)
  }, null, 2));
  const totalCandidates = results.reduce((sum, result) => sum + result.candidateCount, 0);
  const evidenceBackedCases = results.filter(
    result => result.independentEvidenceSources >= 2 && result.evidenceLeads > 0
  ).length;

  const providerQueueBySource = {};
  for (const event of providerQueueEvents) { if (!event.sourceId) continue; const stats = providerQueueBySource[event.sourceId] || (providerQueueBySource[event.sourceId] = { queued: 0, acquired: 0, released: 0, aborted: 0, acquiredWaitMs: 0, maxQueueDepth: 0 }); if (event.type in stats) stats[event.type] += 1; if (event.type === 'acquired') stats.acquiredWaitMs += event.waitMs || 0; stats.maxQueueDepth = Math.max(stats.maxQueueDepth, event.queueDepth || 0); }
  console.log(JSON.stringify({ battery: 'VIDIK shared Crossref acquisition budget', ...sharedDiscoveryAcquisitionBudget.snapshot() }, null, 2));
  assert.ok(sharedDiscoveryAcquisitionBudget.snapshot().attempts <= sharedDiscoveryAcquisitionBudget.snapshot().maxQueriesPerRun,
    'shared Crossref run-wide query budget must never be exceeded');
  console.log(JSON.stringify({ battery: 'VIDIK provider queue diagnostics', providerQueueDiagnostics, providerQueueBySource, providerQueueEventCount: providerQueueEvents.length, gradeCounts, noResultCases: results.filter(result => result.grade === 'NO-RESULT').map(result => result.problem) }, null, 2));
  // Emit actionable per-case quality diagnostics before hard benchmark assertions,
  // so a recall regression can be traced without weakening the certification gate.
  console.log(JSON.stringify({ battery: 'VIDIK per-case quality regression diagnostics', cases: results.filter(result => result.grade !== 'STRONG').map(({ workspace, jurisdiction, problem, grade, candidateCount, actionableCount, relevantCount, relevanceRatio, expectedClassHits, expectedFamilyHits, expectedFamilyCoverage, interventionFamilies, missingFamilies, missingClasses, candidateQualityDefects, nonActionableCandidateDetails, topCandidates, discoveryState, sourceFailureCount, sourceEmptyCount, sourceSearchCount, queryLayers, attemptedQueries, sourceSearchDiagnostics }) => ({ workspace, jurisdiction, problem, grade, candidateCount, actionableCount, relevantCount, relevanceRatio, expectedClassHits, expectedFamilyHits, expectedFamilyCoverage, interventionFamilies, missingFamilies, missingClasses, candidateQualityDefects, nonActionableCandidateDetails, topCandidates, discoveryState, sourceFailureCount, sourceEmptyCount, sourceSearchCount, queryLayers, attemptedQueries, sourceSearchDiagnostics })) }, null, 2));
  assert.equal(results.length, 60);
  assert.equal(results.filter(result => result.resultStatus === 'NO-RESULT').length, 0, 'all 60 cases must return a completed result; NO-RESULT is not a passing benchmark');
  assert.ok(results.every(result => result.grade));
  // Lock the independently validated integrated baseline (2026-12-18).
  // All 60 cases must remain STRONG; no incomplete, blocked, or missing result
  // may be accepted as a green certification. Quality thresholds are not relaxed.
  assert.equal(gradeCounts.STRONG, 60,
    `discovery quality regressed: expected 60 STRONG cases, received ${gradeCounts.STRONG}`);
  assert.equal(gradeCounts['USEFUL-INCOMPLETE'], 0,
    `discovery quality regressed: expected zero USEFUL-INCOMPLETE cases, received ${gradeCounts['USEFUL-INCOMPLETE']}`);
  assert.equal(gradeCounts.BLOCKED, 0,
    `discovery quality regressed: expected zero BLOCKED cases, received ${gradeCounts.BLOCKED}`);
  assert.equal(gradeCounts['NO-RESULT'], 0,
    `discovery quality regressed: expected zero NO-RESULT cases, received ${gradeCounts['NO-RESULT']}`);
  const casesWithExpectedFamilyCoverage = results.filter(result => result.expectedFamilyHits > 0).length;
  assert.ok(casesWithExpectedFamilyCoverage >= 56,
    `expected intervention-family coverage regressed: expected at least 56/60 cases, received ${casesWithExpectedFamilyCoverage}/60`);
  console.log(JSON.stringify({
    battery: 'VIDIK Discovery Quality Baseline — canonical 60-problem discovery sweep',
    cases: results.length,
    providerQueueDiagnostics,
    gradeCounts,
    averageCandidatesPerProblem: Number((totalCandidates / results.length).toFixed(2)),
    averageActionableRatio: Number((
      results.reduce(
        (sum, result) => sum + (result.candidateCount ? result.actionableCount / result.candidateCount : 0),
        0
      ) / results.length
    ).toFixed(2)),
    casesWithExpectedInterventionClassHit: results.filter(result => result.expectedClassHits > 0).length,
    casesWithExpectedFamilyCoverage: results.filter(result => result.expectedFamilyHits > 0).length,
    averageExpectedFamilyCoverage: Number((
      results.reduce((sum, result) => sum + result.expectedFamilyCoverage, 0) / results.length
    ).toFixed(2)),
    evidenceDepthSampleCases: results.filter(result => result.evidenceDepthSampled).length,
    sampledCasesWithTwoIndependentEvidenceSources: evidenceBackedCases,
    casesWithNoCandidates: gradeCounts.BLOCKED,
    casesWithPerfectProductionRelevance: results.filter(
      result => result.candidateCount > 0 && result.productionRelevanceRatio === 1
    ).length,
    casesWithProductionRelevanceGaps: results.filter(
      result => result.productionRelevanceRatio < 1
    ).length,
    totalCandidateQualityDefects: results.reduce(
      (sum, result) => sum + result.candidateQualityDefects, 0
    ),
    diagnostic: {
      casesWithSourceFailures: results.filter(result => result.sourceFailureCount > 0).length,
      totalSourceFailures: results.reduce((sum, result) => sum + result.sourceFailureCount, 0),
      casesWithSourceEmpties: results.filter(result => result.sourceEmptyCount > 0).length,
      totalSourceEmpties: results.reduce((sum, result) => sum + result.sourceEmptyCount, 0),
      averageQueriesAttemptedPerCase: Number((results.reduce((sum, result) => sum + result.attemptedQueries, 0) / results.length).toFixed(2)),
      queryLayerUsage: Object.fromEntries([...new Set(results.flatMap(result => result.queryLayers))].map(layer => [layer, results.filter(result => result.queryLayers.includes(layer)).length])),
      noCandidateCasesWithSourceFailure: results.filter(result => result.candidateCount === 0 && result.sourceFailureCount > 0).map(result => result.problem),
      noCandidateCasesWithAllSourcesEmpty: results.filter(result => result.candidateCount === 0 && result.sourceFailureCount === 0 && result.sourceEmptyCount >= result.sourceSearchCount && result.sourceSearchCount > 0).map(result => result.problem)
    },
    note: 'Discovery grades cover all 60 cases. Evidence-depth metrics cover only the fixed 12-case stratified sample; compare evidence metrics only with runs using this same sample. The validated 2026-12-18 floor is exactly 60 STRONG, zero USEFUL-INCOMPLETE, zero BLOCKED, zero NO-RESULT, and at least 56/60 cases with expected intervention-family coverage. Architectural invariants remain strict.'
  }, null, 2));
  console.log(JSON.stringify(results, null, 2));
});

function evidenceSufficiencyCount(result) {
  return Number(result?.evidenceSufficiency?.independentSourceCount || 0);
}

// Mainline integration certification marker: keep this strict 60/60 gate active on the main-targeted candidate.
