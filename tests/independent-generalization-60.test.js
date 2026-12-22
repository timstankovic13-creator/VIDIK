'use strict';

// Independent generalization evaluation. This set is deliberately disjoint from
// tests/discovery-quality-60-baseline.test.js. It measures current mainline behavior;
// it does not impose the canonical battery's 60/60 STRONG certification floor.
// Do not tune against these cases before the first result is archived.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProviderRequestSlot } = require('../js/data-acquisition');
const {
  discoverSourceDrivenInterventions,
  createDiscoveryAcquisitionBudget,
  taxonomyTerms,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');
const { discoverCandidateUniverseEvidence } = require('../js/source-driven-evidence-discovery');

const CASES = [
  ['municipal','CA','reduce basement flooding in older neighbourhoods'],
  ['municipal','CA','shorten ambulance offload delays at hospitals'],
  ['municipal','CA','increase tree canopy in heat-vulnerable blocks'],
  ['municipal','CA','reduce lead exposure in aging rental housing'],
  ['municipal','CA','improve snow clearance on cycling routes'],
  ['municipal','CA','reduce missed waste collection in remote districts'],
  ['municipal','CA','improve stormwater retention during intense rainfall'],
  ['municipal','CA','reduce isolation among rural older adults'],
  ['municipal','CA','improve access to culturally safe primary care'],
  ['municipal','CA','reduce residential building retrofit barriers'],
  ['municipal','US','reduce repeat 911 calls for behavioural health crises'],
  ['municipal','US','improve drinking water reliability in small towns'],
  ['municipal','US','reduce school bus route disruptions'],
  ['municipal','US','improve cooling access for outdoor workers'],
  ['municipal','US','reduce vacant property fire risk'],
  ['municipal','US','improve language access for emergency alerts'],
  ['municipal','US','reduce sewer overflow events'],
  ['municipal','US','improve safe routes to public schools'],
  ['municipal','UK','reduce damp and mould in social housing'],
  ['municipal','UK','improve access to public toilets in town centres'],
  ['municipal','UK','reduce missed outpatient appointments'],
  ['municipal','UK','improve flood warning reach in rural communities'],
  ['municipal','UK','reduce bus service gaps in low-density areas'],
  ['municipal','UK','improve retrofit uptake in privately rented homes'],
  ['municipal','AU','reduce heat exposure at outdoor public facilities'],
  ['municipal','AU','improve drinking water access in remote settlements'],
  ['municipal','AU','reduce road trauma involving wildlife crossings'],
  ['municipal','AU','improve evacuation readiness in bushfire-prone towns'],
  ['municipal','AU','reduce coastal erosion impacts on public assets'],
  ['municipal','AU','improve access to local government services in remote areas'],
  ['community','CA','improve access to fresh food in northern communities'],
  ['community','CA','reduce youth disconnection from education and work'],
  ['community','CA','improve disability-inclusive recreation access'],
  ['community','CA','reduce newcomer credential recognition barriers'],
  ['community','US','improve re-entry employment after incarceration'],
  ['community','US','reduce household exposure to extreme cold'],
  ['community','US','improve maternal health service access in rural counties'],
  ['community','UK','reduce digital exclusion among older residents'],
  ['community','UK','improve support for unpaid family caregivers'],
  ['community','AU','improve transport access for people with disability'],
  ['research','CA','evaluate interventions that prevent rental housing displacement'],
  ['research','CA','identify effective approaches to reduce municipal water loss'],
  ['research','US','evaluate community paramedicine models for frequent emergency callers'],
  ['research','US','identify interventions that improve heat safety for farmworkers'],
  ['research','UK','evaluate approaches to reduce damp-related respiratory risk in housing'],
  ['research','UK','identify effective local strategies for reducing food waste'],
  ['research','AU','evaluate interventions that improve remote maternity care access'],
  ['research','AU','identify effective strategies for reducing road deaths on regional highways'],
  ['enterprise','CA','reduce delays in municipal capital project procurement'],
  ['enterprise','CA','improve retention of frontline public works employees'],
  ['enterprise','US','reduce energy use in public building portfolios'],
  ['enterprise','US','improve cyber incident recovery time for local agencies'],
  ['enterprise','UK','reduce backlog in building safety inspections'],
  ['enterprise','UK','improve completion rates for adult skills programmes'],
  ['enterprise','AU','reduce maintenance downtime in regional water utilities'],
  ['enterprise','AU','improve reliability of local disaster communications'],
  ['business','CA','reduce spoilage in regional food distribution'],
  ['business','US','improve retention of rural healthcare staff'],
  ['business','UK','reduce delivery emissions for urban retailers'],
  ['business','AU','improve apprentice completion in construction trades'],
];

const EVIDENCE_SAMPLE = new Set([1,6,11,16,21,26,31,36,41,46,51,56]);
const providerSlot = createProviderRequestSlot({ overlapInFlightHosts: ['api.crossref.org'] });

// Preserve the canonical battery's abort-safe provider queue semantics. A case
// timing out while waiting must not hold a future request slot or leak a release.
function createAbortableProviderRequestSlot(signal) {
  return async (source, url) => {
    const slotPromise = providerSlot(source, url, signal);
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
      if (signal.aborted) slotPromise.then(release => release()).catch(() => {});
      throw error;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

function evidenceCount(result) {
  return Number(result?.evidenceSufficiency?.independentSourceCount || 0);
}

function summarizeSourceDiagnostics(discovery) {
  return (discovery.sourceSearches || []).map(search => ({
    sourceId: search.sourceId,
    sourceType: search.sourceType,
    jurisdiction: search.jurisdiction,
    status: search.status,
    queriesAttempted: search.queriesAttempted,
    queryBudget: search.queryBudget,
    skippedQueries: search.skippedQueries,
    terminalFailure: search.terminalFailure,
    stopReason: search.stopReason,
    failedQueryCount: search.failedQueryCount,
    usableQueryCount: search.usableQueryCount,
    failureClasses: search.failureClasses || {},
    failureStages: search.failureStages || {},
    candidatesReturned: search.candidatesReturned,
    recordsConsidered: search.recordsConsidered,
    licenseRejectedRecords: search.licenseRejectedRecords || 0,
    expectedFamilies: search.expectedFamilies || [],
    observedFamilies: search.observedFamilies || [],
    missingFamilies: search.missingFamilies || [],
    attempts: (search.attempts || []).map(attempt => ({
      query: attempt.query,
      queryLayer: attempt.queryLayer || 'original',
      queryPhase: attempt.queryPhase || 'initial',
      status: attempt.status,
      candidatesReturned: attempt.candidatesReturned || 0,
      extractedCandidates: attempt.extractedCandidates,
      rejectedByRelevance: attempt.rejectedByRelevance,
      recordsConsidered: attempt.recordsConsidered || 0,
      licenseRejectedRecords: attempt.licenseRejectedRecords || 0,
      failureReason: attempt.failureReason || null,
      cacheHit: attempt.cacheHit || false,
      sharedRequest: attempt.sharedRequest || false,
      failureStatus: attempt.failureStatus || null,
      providerReason: attempt.providerReason || null,
      failureClass: attempt.failureClass || null,
      failureStage: attempt.failureStage || null,
      terminal: attempt.terminal || false,
      extractionDiagnostics: attempt.extractionDiagnostics ? {
        recordsSeen: attempt.extractionDiagnostics.recordsSeen || 0,
        recordsWithCandidates: attempt.extractionDiagnostics.recordsWithCandidates || 0,
        candidatesExtracted: attempt.extractionDiagnostics.candidatesExtracted || 0,
        rejectionReasons: attempt.extractionDiagnostics.rejectionReasons || {}
      } : null
    }))
  }));
}

test('VIDIK independent 60-problem generalization evaluation (baseline measurement only)', {
  // mapWithConcurrency below already bounds active cases to four. The parent
  // test must permit the same subtest concurrency; concurrency: 1 silently
  // serialized all 60 cases and consumed the entire one-hour test timeout.
  concurrency: 4,
  timeout: 60 * 60 * 1000
}, async (t) => {
  assert.equal(CASES.length, 60, 'independent evaluation must contain exactly 60 cases');
  const seen = new Set();
  for (const [workspace, jurisdiction, problem] of CASES) {
    const key = [workspace,jurisdiction,problem].join('|');
    assert.ok(!seen.has(key), 'duplicate independent case: ' + key);
    seen.add(key);
  }

  const acquisitionBudget = createDiscoveryAcquisitionBudget({ maxQueriesPerRun: 600, maxQueriesPerCase: 10 });
  const results = await mapWithConcurrency(CASES, 4, async ([workspace,jurisdiction,problem], index) => {
    let result = null;
    await t.test('case ' + String(index + 1).padStart(2,'0') + '/60 — ' + jurisdiction + ' — ' + problem,
      { timeout: 4 * 60 * 1000 }, async (caseTest) => {
        const fetchImpl = globalThis.fetch;
        const requestSlot = createAbortableProviderRequestSlot(caseTest.signal);
        const discovery = await discoverSourceDrivenInterventions({
          problem, jurisdiction, workspace, rows: 5, fetchImpl,
          providerRequestSlot: requestSlot,
          signal: caseTest.signal,
          acquisitionBudget,
          caseKey: [workspace, jurisdiction, problem].join('|')
        });
        assert.equal(discovery.problem, problem);
        assert.ok(discovery.discoveryHash, 'missing discovery hash');
        assert.ok(discovery.sourceSearches.length > 0, 'no source searches');
        assert.equal(discovery.interventionUniverse.recommendationEligible, false);
        const candidates = discovery.candidates || [];
        assert.ok(candidates.every(x => x.discovery?.leadOnly === true), 'candidate crossed lead-only boundary');
        assert.ok(candidates.every(x => x.discovery?.effectsImported === false), 'effect imported during discovery');

        const relevant = candidates.filter(x => interventionMatchesProblem(problem,x,workspace));
        const actionable = candidates.filter(x => isActionableInterventionTitle(x.name,x.discoveryText));
        const terms = taxonomyTerms(problem,workspace).map(x => x.toLowerCase());
        const classHits = candidates.filter(x => terms.some(term =>
          String((x.name || '') + ' ' + (x.discoveryText || '')).toLowerCase().includes(term)
        )).length;
        const families = new Set(candidates.flatMap(x => x.interventionFamily || []));
        const expectedFamilies = expectedInterventionFamilies(problem,workspace);
        const familyHits = expectedFamilies.filter(x => families.has(x));
        let evidence = null;
        if (candidates.length && EVIDENCE_SAMPLE.has(index)) {
          evidence = await discoverCandidateUniverseEvidence({
            problem,candidates,rows:3,maxCandidates:2,fetchImpl,
            providerRequestSlot: (source,url) => providerSlot(source,url,caseTest.signal),
            signal: caseTest.signal
          });
          assert.equal(evidence.recommendationEligible,false);
          assert.equal(evidence.effectsImported,false);
          assert.ok(evidence.candidateEvidence.every(x => x.sourceSearches.length >= 2));
          assert.ok(evidence.candidateEvidence.every(x =>
            x.evidenceLeads.every(lead => lead.evidenceLeadOnly === true && lead.causalEffectImported === false)
          ));
        }
        const relevance = candidates.length ? relevant.length / candidates.length : 0;
        let grade = 'BLOCKED';
        if (candidates.length && actionable.length === candidates.length && relevance >= 0.5 &&
            classHits > 0 && families.size >= 2) grade = 'STRONG';
        else if (candidates.length && relevant.length) grade = 'USEFUL-INCOMPLETE';
        const evidenceCandidates = evidence?.candidateEvidence || [];
        result = {
          index:index+1,workspace,jurisdiction,problem,grade,
          candidateCount:candidates.length,actionableCount:actionable.length,
          relevantCount:relevant.length,relevanceRatio:Number(relevance.toFixed(3)),
          expectedClassHits:classHits,expectedFamilyHits:familyHits.length,
          expectedFamilyCount:expectedFamilies.length,
          expectedFamilyCoverage:expectedFamilies.length ? Number((familyHits.length/expectedFamilies.length).toFixed(3)) : 1,
          interventionFamilies:[...families],evidenceDepthSampled:EVIDENCE_SAMPLE.has(index),
          evidenceLeads:evidenceCandidates.reduce((n,x)=>n+(x.evidenceLeads?.length || 0),0),
          maxIndependentEvidenceSources:Math.max(0,...evidenceCandidates.map(evidenceCount)),
          sourceSearchCount:discovery.sourceSearches.length,
          sourceFailures:discovery.sourceSearches.reduce((n,x)=>n+(x.failedQueryCount || 0),0),
          attemptedQueries:discovery.sourceSearches.reduce((n,x)=>n+(x.queriesAttempted || 0),0),
          stoppingReason:discovery.interventionUniverse.stoppingReason,
          sourceDiagnostics:summarizeSourceDiagnostics(discovery),
          discoveryDiagnostics:{
            sourceApplicabilityDecision:discovery.sourceApplicability?.decision || null,
            eligibleSources:discovery.sourceApplicability?.eligibleSources || [],
            matchedSources:discovery.sourceApplicability?.matchedSources || [],
            diagnosticCounts:discovery.interventionUniverse?.diagnosticCounts || {},
            expectedFamilies:discovery.interventionUniverse?.expectedInterventionFamilies || [],
            observedFamilies:discovery.interventionUniverse?.observedInterventionFamilies || [],
            missingFamilies:discovery.interventionUniverse?.missingInterventionFamilies || [],
            expectedClasses:discovery.interventionUniverse?.expectedInterventionClasses || [],
            observedClasses:discovery.interventionUniverse?.observedInterventionClasses || [],
            missingClasses:discovery.interventionUniverse?.missingInterventionClasses || [],
            familyCoverageRatio:discovery.interventionUniverse?.coverageRatio ?? null,
            classCoverageRatio:discovery.interventionUniverse?.classCoverageRatio ?? null
          },
          candidateQualityDetails:candidates.map(x=>({
            name:x.name,
            source:x.discovery?.source || null,
            actionable:isActionableInterventionTitle(x.name,x.discoveryText),
            relevant:interventionMatchesProblem(problem,x,workspace),
            interventionFamily:x.interventionFamily || []
          })),
          topCandidates:candidates.slice(0,5).map(x=>x.name),
          candidateQualityDefects:candidates.filter(x=>!isActionableInterventionTitle(x.name,x.discoveryText)).length
        };
        console.log('VIDIK_INDEPENDENT_60_CASE=' + JSON.stringify(result));
      });
    return result || {
      index:index+1,workspace,jurisdiction,problem,grade:'NO-RESULT',
      candidateCount:0,actionableCount:0,relevantCount:0,relevanceRatio:0,
      expectedClassHits:0,expectedFamilyHits:0,expectedFamilyCount:0,
      expectedFamilyCoverage:0,interventionFamilies:[],evidenceDepthSampled:EVIDENCE_SAMPLE.has(index),
      evidenceLeads:0,maxIndependentEvidenceSources:0,sourceSearchCount:0,
      sourceFailures:0,attemptedQueries:0,stoppingReason:'case-did-not-return-result',
      topCandidates:[],candidateQualityDefects:0
    };
  });

  const grades = Object.fromEntries(['STRONG','USEFUL-INCOMPLETE','BLOCKED','NO-RESULT'].map(g =>
    [g,results.filter(x=>x.grade===g).length]));
  const sourceSearchDiagnostics = results.flatMap(x=>x.sourceDiagnostics || []);
  const sourceFailureClasses = {};
  const sourceFailureStages = {};
  const sourceStatusCounts = {};
  const sourceQueryLayers = {};
  const extractionRejectionReasons = {};
  for (const search of sourceSearchDiagnostics) {
    sourceStatusCounts[search.status] = (sourceStatusCounts[search.status] || 0) + 1;
    for (const [kind,count] of Object.entries(search.failureClasses || {})) sourceFailureClasses[kind] = (sourceFailureClasses[kind] || 0) + count;
    for (const [stage,count] of Object.entries(search.failureStages || {})) sourceFailureStages[stage] = (sourceFailureStages[stage] || 0) + count;
    for (const attempt of search.attempts || []) {
      sourceQueryLayers[attempt.queryLayer] = (sourceQueryLayers[attempt.queryLayer] || 0) + 1;
      for (const [reason,count] of Object.entries(attempt.extractionDiagnostics?.rejectionReasons || {})) extractionRejectionReasons[reason] = (extractionRejectionReasons[reason] || 0) + count;
    }
  }
  const summary = {
    evaluation:'VIDIK independent generalization — diagnostic measurement',
    sourceSearchStatusCounts:sourceStatusCounts,
    sourceFailureClasses,
    sourceFailureStages,
    sourceQueryLayers,
    extractionRejectionReasons,
    caseCount:results.length,
    grades,
    averageCandidatesPerProblem:Number((results.reduce((n,x)=>n+x.candidateCount,0)/60).toFixed(2)),
    casesWithExpectedClassHit:results.filter(x=>x.expectedClassHits>0).length,
    casesWithExpectedFamilyHit:results.filter(x=>x.expectedFamilyHits>0).length,
    averageExpectedFamilyCoverage:Number((results.reduce((n,x)=>n+x.expectedFamilyCoverage,0)/60).toFixed(3)),
    evidenceDepthSampleCases:results.filter(x=>x.evidenceDepthSampled).length,
    sampledCasesWithTwoIndependentSources:results.filter(x=>x.evidenceDepthSampled && x.maxIndependentEvidenceSources>=2).length,
    casesWithSourceFailures:results.filter(x=>x.sourceFailures>0).length,
    totalSourceFailures:results.reduce((n,x)=>n+x.sourceFailures,0),
    totalCandidateQualityDefects:results.reduce((n,x)=>n+x.candidateQualityDefects,0),
    crossrefQueryReuse:{queryAttempts:sourceSearchDiagnostics.filter(search=>search.sourceId==='crossref-works').reduce((n,search)=>n+(search.attempts||[]).length,0),cacheHits:sourceSearchDiagnostics.filter(search=>search.sourceId==='crossref-works').reduce((n,search)=>n+(search.attempts||[]).filter(attempt=>attempt.cacheHit).length,0),sharedRequests:sourceSearchDiagnostics.filter(search=>search.sourceId==='crossref-works').reduce((n,search)=>n+(search.attempts||[]).filter(attempt=>attempt.sharedRequest).length,0),batchBudget:acquisitionBudget.snapshot()},
    note:'Exploratory first-look measurement only. No 60/60 STRONG pass threshold is imposed. Preserve this result before any tuning; compare only against this same frozen case set for subsequent change measurement.'
  };
  console.log('VIDIK_INDEPENDENT_60_SUMMARY=' + JSON.stringify(summary));
  console.log('VIDIK_INDEPENDENT_60_CASES=' + JSON.stringify(results));
  assert.equal(results.length,60);
  assert.equal(grades['NO-RESULT'],0,'all 60 independent cases must complete; NO-RESULT is not silently accepted');
  assert.ok(results.every(x=>x.grade && x.sourceSearchCount>0),'every case must return a scored discovery result');
});
