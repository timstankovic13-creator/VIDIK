'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRecordingFetch, createReplayFetch, withDiscoveryCaptureScope } = require('../js/discovery-capture');
const { discoverSourceDrivenInterventions, taxonomyTerms, isActionableInterventionTitle, interventionMatchesProblem, expectedInterventionFamilies, discoveryCoverage, buildDiscoveryQueries } = require('../js/source-driven-intervention-discovery');
const { discoverCandidateEvidence, discoverCandidateUniverseEvidence, queryFor, evidenceLeadRelevance, extractPubmedAbstracts } = require('../js/source-driven-evidence-discovery');

function benchmarkResultEntries(results) {
  const canonical = results.map(result => ({
    workspace: result.workspace,
    jurisdiction: result.jurisdiction,
    problem: result.problem,
    candidateCount: result.candidateCount,
    actionableCount: result.actionableCount,
    titleOnlyActionableCount: result.titleOnlyActionableCount,
    descriptionSupportedActionableCount: result.descriptionSupportedActionableCount,
    expectedClassHits: result.expectedClassHits,
    expectedFamilyHits: result.expectedFamilyHits,
    expectedFamilyCoverage: result.expectedFamilyCoverage,
    relevantCount: result.relevantCount,
    productionRelevantCount: result.productionRelevantCount,
    candidateQualityDefects: result.candidateQualityDefects,
    interventionFamilies: result.interventionFamilies,
    topCandidates: result.topCandidates,
    evidenceLeads: result.evidenceLeads,
    independentEvidenceSources: result.independentEvidenceSources,
    evidenceComplete: result.evidenceComplete,
    grade: result.grade,
    discoveryState: result.discoveryState,
    discoveryStages: {
      sourceCount: result.discoveryStages.sourceCount,
      queryAttempts: result.discoveryStages.queryAttempts,
      retrievalFailures: result.discoveryStages.retrievalFailures,
      failedSources: result.discoveryStages.failedSources,
      sourceFailureClasses: result.discoveryStages.sourceFailureClasses,
      successfulQueriesWithNoRecords: result.discoveryStages.successfulQueriesWithNoRecords,
      catalogQueries: result.discoveryStages.catalogQueries,
      catalogRecordsConsidered: result.discoveryStages.catalogRecordsConsidered,
      catalogRecordsWithCandidates: result.discoveryStages.catalogRecordsWithCandidates,
      catalogExtractedCandidates: result.discoveryStages.catalogExtractedCandidates,
      catalogRejectedByRelevance: result.discoveryStages.catalogRejectedByRelevance,
      extractionRejections: result.discoveryStages.extractionRejections
    }
  }));
  return canonical.map((entry, index) => ({\n    key: [entry.workspace, entry.jurisdiction, entry.problem].join('|'),\n    sha256: crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex')\n  }));\n}\n\nfunction benchmarkResultDigest(results) {\n  return crypto.createHash('sha256').update(JSON.stringify(benchmarkResultEntries(results))).digest('hex');\n}

const CASES = [
  // Municipal / public sector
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
  // Business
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
  // Community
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
  // Research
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
  // Enterprise
  ['enterprise','US','reduce digital access gaps'],
  ['enterprise','US','reduce cybersecurity incident risk'],
  ['enterprise','US','reduce procurement cycle time'],
  ['enterprise','CA','reduce employee burnout'],
  ['enterprise','CA','improve remote service delivery'],
  ['enterprise','UK','reduce regulatory compliance delays'],
  ['enterprise','UK','improve data governance'],
  ['enterprise','AU','reduce infrastructure maintenance backlog'],
  ['enterprise','AU','improve emergency response coordination'],
  ['enterprise','CA','reduce accessibility barriers in digital services'],  // Additional open-world generalization cases — deliberately outside the original 60
  ['municipal','CA','reduce tenant displacement'],
  ['municipal','US','reduce ambulance response times'],
  ['municipal','US','increase residential water conservation'],
  ['municipal','UK','reduce school exclusion'],
  ['municipal','AU','improve stormwater resilience'],
  ['municipal','CA','reduce street homelessness among people with complex needs'],
  ['municipal','US','reduce repeat domestic violence'],
  ['municipal','UK','increase household energy efficiency'],
  ['business','US','reduce failed software deployments'],
  ['business','CA','reduce invoice processing time'],
  ['business','UK','improve customer complaint resolution'],
  ['business','AU','reduce warehouse picking errors'],
  ['business','US','improve first-year employee retention'],
  ['business','CA','reduce product return rates'],
  ['business','UK','reduce employee absenteeism'],
  ['business','AU','improve field-service scheduling'],
  ['community','CA','reduce newcomer language barriers'],
  ['community','US','increase access to primary care'],
  ['community','UK','reduce loneliness among young adults'],
  ['community','AU','improve evacuation readiness for remote communities'],
  ['community','CA','reduce barriers to legal assistance'],
  ['community','US','improve access to disability employment supports'],
  ['community','UK','reduce food waste at household level'],
  ['community','AU','improve access to community mental health services'],
  ['research','US','evaluate interventions to reduce repeat offending'],
  ['research','CA','study interventions to improve medication adherence'],
  ['research','UK','study interventions to reduce care-home falls'],
  ['research','AU','study interventions to improve drought resilience'],
  ['research','US','evaluate interventions to improve public library access'],
  ['research','CA','study interventions to reduce utility disconnections'],
  ['research','UK','study interventions to improve employment after incarceration'],
  ['research','AU','evaluate interventions to reduce road deaths in rural areas'],
  ['enterprise','US','reduce identity-access management failures'],
  ['enterprise','CA','reduce contract approval cycle time'],
  ['enterprise','UK','improve knowledge transfer between teams'],
  ['enterprise','AU','reduce service desk resolution time'],
  ['enterprise','US','improve disaster recovery readiness'],
  ['enterprise','CA','reduce cloud infrastructure costs'],
  ['enterprise','UK','reduce employee phishing susceptibility'],
  ['enterprise','AU','improve records retention compliance'],
];

const DOMAIN_TERMS = {
  safety: ['crime','violence','injur','overdose','safety','firearm','emergency'],
  housing: ['homeless','housing','eviction','shelter','rough sleeping'],
  health: ['health','hospital','clinic','overdose','mental','heat','illness'],
  food: ['food','hunger','nutrition'],
  climate: ['heat','wildfire','smoke','flood','climate','bushfire','disaster'],
  mobility: ['transit','traffic','pedestrian','mobility','delivery','congestion'],
  economic: ['business','cost','supply','procurement','economic','churn'],
  employment: ['employee','worker','workforce','hiring','training','burnout','automation'],
  accessibility: ['access','accessible','disabilit','newcomer','digital'],
  infrastructure: ['infrastructure','maintenance','delivery','cycle','backlog'],
  governance: ['regulatory','compliance','governance','data'],
};

function termsFor(problem) {
  const p = problem.toLowerCase();
  return Object.entries(DOMAIN_TERMS).filter(([, terms]) => terms.some(t => p.includes(t))).map(([d]) => d);
}

function candidateRelevant(problem, candidate, workspace) {
  return interventionMatchesProblem(problem, candidate, workspace);
}

function summarizeProviderFailures(sourceSearches = []) {
  const summary = {};
  for (const search of sourceSearches) {
    const provider = String(search.sourceId || 'unknown');
    for (const attempt of search.attempts || []) {
      if (attempt.status !== 'search-failed') continue;
      const entry = summary[provider] || (summary[provider] = {
        failures: 0, statusCounts: {}, reasonCounts: {},
        retryAfterCount: 0, maxRetryAfterMs: 0
      });
      entry.failures += 1;
      const status = String(attempt.failureStatus ?? 'unknown');
      entry.statusCounts[status] = (entry.statusCounts[status] || 0) + 1;
      const reason = String(attempt.providerReason || attempt.failureReason || 'unknown').slice(0, 160);
      entry.reasonCounts[reason] = (entry.reasonCounts[reason] || 0) + 1;
      if (Number.isFinite(attempt.retryAfterMs)) {
        entry.retryAfterCount += 1;
        entry.maxRetryAfterMs = Math.max(entry.maxRetryAfterMs, attempt.retryAfterMs);
      }
    }
  }
  return summary;
}

test('provider failure diagnostics preserve source, HTTP status, reason, and retry-after without retaining request URLs', () => {
  const summary = summarizeProviderFailures([
    { sourceId: 'openalex-works', attempts: [
      { status: 'search-failed', failureStatus: 429, providerReason: 'daily budget exceeded', retryAfterMs: 3600000, url: 'https://secret.example/?token=hidden' },
      { status: 'search-failed', failureStatus: 503, failureReason: 'upstream-http:503' }
    ] },
    { sourceId: 'crossref-works', attempts: [
      { status: 'search-failed', failureStatus: 429, providerReason: 'rate limit' }
    ] }
  ]);
  assert.equal(summary['openalex-works'].failures, 2);
  assert.equal(summary['openalex-works'].statusCounts['429'], 1);
  assert.equal(summary['openalex-works'].reasonCounts['daily budget exceeded'], 1);
  assert.equal(summary['openalex-works'].retryAfterCount, 1);
  assert.equal(summary['openalex-works'].maxRetryAfterMs, 3600000);
  assert.equal(summary['crossref-works'].failures, 1);
  assert.equal(JSON.stringify(summary).includes('secret.example'), false);
});

test('unified discovery planner preserves historical recall, family, class, taxonomy, and mechanism lanes within one source budget', () => {
  const discoveryModule = require('../js/source-driven-intervention-discovery');
  const plan = discoveryModule.buildDiscoveryQueryPlan('reduce violent crime', 'municipal');
  assert.equal(plan.length, 18);
  assert.ok(plan.some(item => item.query === 'reduce violent crime' && item.queryLayer === 'original'));
  assert.ok(plan.some(item => /focused deterrence|community violence intervention|violence interruption/i.test(item.query) && item.queryLayer === 'recall'));
  assert.ok(plan.some(item => item.queryLayer === 'family-expansion'));
  assert.ok(plan.some(item => item.queryLayer === 'legacy-class-expansion'));
  assert.ok(plan.some(item => item.queryLayer === 'workspace-taxonomy'));
  assert.ok(plan.some(item => item.queryLayer === 'mechanism/admin'));
  assert.equal(new Set(plan.map(item => item.query)).size, plan.length);
  assert.ok(plan.every(item => item.queryLayer && item.query));
});

test('unified planner does not let a large recall pack starve missing-class retrieval', () => {
  const discoveryModule = require('../js/source-driven-intervention-discovery');
  for (const [workspace, problem] of [
    ['municipal', 'reduce violent crime'],
    ['business', 'improve small business survival'],
    ['enterprise', 'reduce procurement cycle time'],
    ['research', 'study interventions to reduce pedestrian injuries']
  ]) {
    const plan = discoveryModule.buildDiscoveryQueryPlan(problem, workspace);
    assert.ok(plan.some(item => item.queryLayer === 'legacy-class-expansion'), workspace + ': missing class lane was starved');
    assert.ok(plan.some(item => item.queryLayer === 'family-expansion'), workspace + ': family lane was starved');
    assert.ok(plan.some(item => item.queryLayer === 'workspace-taxonomy'), workspace + ': taxonomy lane was starved');
  }
});

test('targeted recall packs cover the observed blocked-case discovery lanes without changing taxonomy synthesis', () => {
  const cases = [
    ['municipal','reduce violent crime', /focused deterrence|community violence intervention|violence interruption/i],
    ['municipal','reduce wildfire smoke exposure', /wildfire smoke mitigation|smoke filtration|clean air shelter/i],
    ['business','improve small business survival', /small business grant|working capital support|business continuity support/i],
    ['business','reduce employee turnover', /retention program|manager training|flexible scheduling/i],
    ['business','reduce workplace injuries', /safety training|engineering control|ergonomic assessment/i],
    ['community','reduce heat exposure', /cooling centre|clean air shelter|home cooling/i],
    ['community','reduce wildfire evacuation barriers', /wildfire evacuation support|evacuation assistance|safe passage/i],
    ['research','evaluate interventions for food insecurity', /food voucher|community food hub|school meal program/i],
    ['research','study wildfire smoke mitigation', /wildfire smoke mitigation|smoke filtration|clean air shelter/i],
    ['enterprise','reduce procurement cycle time', /procurement process redesign|procurement workflow automation|e-procurement/i],
    ['enterprise','improve data governance', /data governance program|master data management|data stewardship program/i]
  ];
  for (const [workspace, problem, expected] of cases) {
    const queries = buildDiscoveryQueries(problem, workspace);
    assert.ok(queries.length <= 18, 'query budget exceeded for ' + problem);
    assert.ok(queries.some(query => expected.test(query)), 'recall lane missing for ' + problem);
  }
});

test('discovery recall preserves budget for later layers and covers the newly blocked operational lanes', () => {
  const cases = [
    ['business','reduce supply chain disruption', /supply chain visibility|demand forecasting|inventory buffer|supplier diversification/i],
    ['research','study effective heat-health interventions', /cooling centre|clean air shelter|heat-health intervention/i],
    ['enterprise','reduce employee burnout', /workload management|manager training|employee assistance program|job redesign/i],
    ['enterprise','improve emergency response coordination', /incident command|emergency operations centre|mutual aid coordination|incident management/i]
  ];
  for (const [workspace, problem, expected] of cases) {
    const queries = buildDiscoveryQueries(problem, workspace);
    assert.ok(queries.length <= 18, 'query budget exceeded for ' + problem);
    assert.ok(queries.some(query => expected.test(query)), 'recall lane missing for ' + problem);
    assert.ok(queries.some(query => /program|service|process|implementation|operational|management/i.test(query)), 'later discovery layers were crowded out for ' + problem);
  }
});

test('document-like source titles cannot become intervention candidates through positive project/program signals', () => {
  const rejected = [
    'Manitoba Capital Plans Project Status',
    'Follow-up study of inmates under opioid agonist treatment before and after release',
    'Industrial Energy Efficiency Accelerator (IEEA): successful projects',
    'NatureScot Natural Capital Tool: Ecosystem Service Capacity',
    'Evaluation findings for a food voucher initiative',
    'Project Update: Emergency Response Modernization'
  ];
  for (const title of rejected) {
    assert.equal(isActionableInterventionTitle(title, ''), false, 'document-like title leaked: ' + title);
  }
});

test('enterprise discovery profiles control class retrieval and reject cross-domain leakage', () => {
  const emergencyQueries = buildDiscoveryQueries('improve emergency response coordination', 'enterprise');
  const dataQueries = buildDiscoveryQueries('improve data governance', 'enterprise');
  const complianceQueries = buildDiscoveryQueries('reduce regulatory compliance delays', 'enterprise');
  assert.ok(emergencyQueries.some(query => /emergency response coordination|incident command|business continuity response/i.test(query)));
  assert.ok(dataQueries.some(query => /master data management|data governance program|privacy impact assessment/i.test(query)));
  assert.ok(complianceQueries.some(query => /compliance automation|internal controls|workflow redesign/i.test(query)));
  assert.equal(interventionMatchesProblem('reduce regulatory compliance delays', { name: 'Permit Modernization', discoveryText: 'permit modernization service' }, 'enterprise'), true);
  assert.equal(interventionMatchesProblem('improve data governance', { name: 'Permit Modernization', discoveryText: 'permit compliance service' }, 'enterprise'), false);
  assert.equal(interventionMatchesProblem('improve emergency response coordination', { name: 'Preventive Maintenance', discoveryText: 'asset maintenance service' }, 'enterprise'), false);
  assert.equal(interventionMatchesProblem('improve emergency response coordination', { name: 'Incident Command', discoveryText: 'enterprise incident command capability' }, 'enterprise'), true);
});

test('VIDIK discovery quality contracts: records are not interventions and weak searches expose missing option classes', () => {
  assert.equal(isActionableInterventionTitle('Crime Statistics Dataset','Annual crime counts by neighbourhood'), false);
  assert.equal(isActionableInterventionTitle('Rottnest Island Temperature Observations','Hourly temperature measurements'), false);
  assert.equal(isActionableInterventionTitle('Canada Structures','Infrastructure service program metadata'), false);
  assert.equal(isActionableInterventionTitle('Community Violence Intervention Program','A service delivering violence interruption and outreach'), true);
  assert.equal(isActionableInterventionTitle('Preventive Maintenance Service','Asset maintenance service'), true);
  assert.equal(isActionableInterventionTitle('Public Wi-Fi Access Program','Free public wireless access in community facilities'), true);
  assert.equal(isActionableInterventionTitle('Device Lending Service','Lending computers and tablets to residents'), true);
  assert.equal(isActionableInterventionTitle('The National Service Provider List (NSPL)','Directory of service providers'), false);
  assert.equal(isActionableInterventionTitle('National assessment of harmful algal bloom preparedness and future needs','Preparedness assessment and future needs'), false);
  assert.equal(isActionableInterventionTitle('Barriers to accessibility encountered by persons with disabilities, aged 15 years and over, Canada, 2024','Survey estimates of barriers'), false);
  assert.equal(isActionableInterventionTitle('Excellence in Service Delivery','Service delivery performance'), false);
  assert.equal(isActionableInterventionTitle('Artificial Intelligence (AI) use cases in the Ontario Public Service','Catalogue of use cases'), false);
  assert.equal(isActionableInterventionTitle('National assessment of harmful algal bloom preparedness and future needs','Preparedness assessment and future needs'), false);
  assert.equal(isActionableInterventionTitle('Barriers to accessibility encountered by persons with disabilities, aged 15 years and over, Canada, 2024','Survey estimates of barriers'), false);
  assert.equal(isActionableInterventionTitle('Excellence in Service Delivery','Service delivery performance'), false);
  assert.equal(isActionableInterventionTitle('Artificial Intelligence (AI) use cases in the Ontario Public Service','Catalogue of use cases'), false);
  assert.equal(isActionableInterventionTitle('Next Generation Of Jobs Fund grant recipients','List of organizations receiving grants'), false);
  assert.equal(isActionableInterventionTitle('Crime Data Registry','Administrative records'), false);
  assert.equal(isActionableInterventionTitle('Customer Satisfaction Feedback Initiative – Service Questionnaire Results','Questionnaire results'), false);
  assert.equal(isActionableInterventionTitle('Housing Program Evaluation Findings','Evaluation findings'), false);
  assert.ok(require('../js/source-driven-intervention-discovery').inferInterventionFamily('Partner Assault Response Program').includes('public-safety'));
  assert.ok(expectedInterventionFamilies('reduce digital access gaps','municipal').includes('digital-access'));
  assert.ok(taxonomyTerms('reduce residential energy burden','municipal').some(term => /energy|utility|weatherization/i.test(term)));
  assert.ok(buildDiscoveryQueries('reduce violent crime','municipal').some(query => /violence interruption|focused deterrence|hot spot policing/i.test(query)));
  assert.ok(buildDiscoveryQueries('reduce customer churn','business').some(query => /customer retention|loyalty|pricing intervention/i.test(query)));
  assert.ok(buildDiscoveryQueries('reduce cybersecurity incident risk','enterprise').some(query => /zero trust|multi factor authentication|endpoint detection/i.test(query)));
  assert.ok(buildDiscoveryQueries('reduce digital access gaps','community').some(query => /device lending|broadband voucher|digital inclusion/i.test(query)));
  assert.deepEqual(taxonomyTerms('improve emergency response coordination','enterprise'), ['emergency response coordination','incident command','business continuity response','emergency operations centre','mutual aid coordination']);
  assert.deepEqual(taxonomyTerms('improve data governance','enterprise'), ['data governance program','master data management','data stewardship program','data quality management','data standards program','privacy impact assessment','compliance automation','internal controls']);
  assert.equal(isActionableInterventionTitle('Master Data Management','Enterprise master data management capability'), true);
  assert.equal(isActionableInterventionTitle('Incident Command','Incident command and coordination capability'), true);
  assert.equal(isActionableInterventionTitle('National data governance report','Annual findings and recommendations'), false);
  assert.equal(interventionMatchesProblem('improve data governance', { name: 'Master Data Management', discoveryText: 'enterprise master data management capability' }, 'enterprise'), true);
  assert.equal(interventionMatchesProblem('improve emergency response coordination', { name: 'Incident Command', discoveryText: 'enterprise incident command capability' }, 'enterprise'), true);
  assert.equal(interventionMatchesProblem('improve emergency response coordination', { name: 'Preventive Maintenance', discoveryText: 'asset maintenance service' }, 'enterprise'), false);
  // Weak source libraries must trigger bounded, family-specific literature expansion rather than
  // a single broad query; the fanout remains governed and discovery-only.
  const discoveryModule = require('../js/source-driven-intervention-discovery');
  assert.ok(discoveryModule.buildDiscoveryQueries('reduce violent crime','municipal').length <= 18);
  assert.match(queryFor({ name: 'Partner Assault Response Program', interventionFamily: ['public-safety'] }, 'reduce violent crime'), /violence interruption|focused deterrence|hot spot policing|community violence intervention/);
  assert.equal(evidenceLeadRelevance('Housing First randomized trial for homeless adults', { name: 'Housing First', interventionFamily: ['housing'] }, 'reduce homelessness'), 'candidate-match');
  assert.equal(evidenceLeadRelevance('Rental assistance evaluation for homeless adults', { name: 'Permanent Housing Access Program', discoveryText: 'rental assistance and permanent housing placement', interventionFamily: ['housing'] }, 'reduce homelessness'), 'candidate-match');
  assert.equal(evidenceLeadRelevance('Community violence intervention evaluation', { name: 'Partner Assault Response Program', interventionFamily: ['public-safety'] }, 'reduce violent crime'), 'family-match');
  assert.equal(evidenceLeadRelevance('Violent crime trends among residents', { name: 'Partner Assault Response Program', interventionFamily: ['public-safety'] }, 'reduce violent crime'), 'problem-match');
  const pubmedXml = '<PubmedArticle><MedlineCitation><PMID>12345</PMID><Article><ArticleTitle>Intervention trial</ArticleTitle><Abstract><AbstractText>Community violence intervention reduced assault injuries.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle>';
  assert.equal(extractPubmedAbstracts(pubmedXml)['12345'], 'Community violence intervention reduced assault injuries.');
  assert.equal(evidenceLeadRelevance('Evaluation of community violence intervention', { name: 'Community Violence Intervention Program', interventionFamily: ['public-safety'] }, 'reduce violent crime'), 'candidate-match');
  assert.equal(evidenceLeadRelevance('Violence prevention program evaluation for urban neighborhoods', { name: 'Community Violence Intervention Program', interventionFamily: ['public-safety'] }, 'reduce violent crime'), 'family-match');
  assert.equal(evidenceLeadRelevance('Violence-prevention programmes in urban neighborhoods', { name: 'Community Violence Intervention Program', interventionFamily: ['public-safety'] }, 'reduce violent crime'), 'family-match');
  assert.equal(evidenceLeadRelevance('Housing outcomes after a community intervention', { name: 'Rental Assistance Program', interventionFamily: ['housing'] }, 'reduce homelessness'), 'family-match');

  const municipalSafety=expectedInterventionFamilies('reduce violent crime','municipal');
  const businessChurn=expectedInterventionFamilies('reduce customer churn','business');
  const enterpriseCyber=expectedInterventionFamilies('reduce cybersecurity incident risk','enterprise');
  assert.ok(municipalSafety.includes('public-safety'));
  assert.ok(businessChurn.includes('economic-support'));
  assert.ok(enterpriseCyber.includes('cybersecurity'));
  assert.notDeepEqual(municipalSafety,businessChurn);
  assert.notDeepEqual(businessChurn,enterpriseCyber);

  const coverage=discoveryCoverage('reduce violent crime','municipal',[
    {interventionFamily:['housing']},
    {interventionFamily:['health-service']}
  ]);
  assert.ok(coverage.missingFamilies.length>0,'missing intervention classes must remain visible instead of being treated as complete');
  assert.ok(coverage.coverageRatio<1);
});

test('literature-like administrative titles are not promoted to intervention candidates', () => {
  const { isActionableInterventionTitle } = require('../js/source-driven-intervention-discovery');
  const rejected = [
    'Office for Zero Emission Vehicles',
    'Air quality: reducing nitrogen dioxide air pollution in 33 local authorities (England)',
    '£7 million fund for local action to cut air pollution',
    'Preventing air pollution',
    'Success Profiles',
    'PM: From today Britain will value the hard hat as much as the graduation cap',
    'Education and training: Success Rates in England 2012/13',
    'Good Work for All programme deep dive',
    'Government of Canada announces funding to help families',
    'Supporting vulnerable people before and during cold weather: for those providing services to rough sleepers',
    'DBS privacy impact assessment',
    'UK Emissions Trading Scheme for maritime: how to comply',
    'SolarHomes programme annual performance report',
    'Minor use pesticide programme evaluation findings'
  ];
  for (const title of rejected) {
    assert.equal(isActionableInterventionTitle(title), false, 'administrative/document-like title leaked: ' + title);
  }
  const accepted = [
    'focused deterrence',
    'community violence intervention program',
    'digital permitting',
    'procurement workflow automation',
    'broadband subsidy',
    'preventive maintenance',
    'manager training'
  ];
  for (const title of accepted) {
    assert.equal(isActionableInterventionTitle(title), true, 'real intervention was rejected: ' + title);
  }
});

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

test('VIDIK INSIGHT QUALITY BATTERY: 100 genuinely different problems produce inspectable, governed decision intelligence', async () => {
  const capturePath = process.env.VIDIK_DISCOVERY_CAPTURE_PATH;
  const replayPath = process.env.VIDIK_DISCOVERY_REPLAY_PATH;
  assert.ok(!(capturePath && replayPath), 'capture and replay modes cannot be enabled together');
  let capture = null;
  let replayFixture = null;
  let fetchImpl;
  if (replayPath) {
    replayFixture = JSON.parse(await fs.readFile(replayPath, 'utf8'));
    fetchImpl = createReplayFetch(replayFixture);
  } else if (capturePath) {
    // The full 100-problem run is captured with per-response gzip compression.
    // The aggregate budget applies to persisted bytes; oversized or incompressible
    // responses still fail closed and cannot be represented as a complete fixture.
    capture = createRecordingFetch({ maxBodyBytes: 16 * 1024 * 1024, maxTotalBytes: 128 * 1024 * 1024 });
    fetchImpl = capture.fetchImpl;
  }
  const results = await mapWithConcurrency(CASES, 8, async ([workspace, jurisdiction, problem]) => withDiscoveryCaptureScope(workspace + '|' + jurisdiction + '|' + problem, async () => {
    const discovery = await discoverSourceDrivenInterventions({ problem, jurisdiction, workspace, rows: 5, fetchImpl });
    assert.equal(discovery.problem, problem);
    assert.ok(discovery.discoveryHash, workspace + ': missing discovery hash for ' + problem);
    assert.ok(discovery.sourceSearches.length > 0, workspace + ': no source searches for ' + problem);
    assert.ok(Array.isArray(discovery.interventionUniverse.expectedInterventionFamilies));
    assert.ok(Array.isArray(discovery.interventionUniverse.observedInterventionFamilies));
    assert.ok(Array.isArray(discovery.interventionUniverse.missingInterventionFamilies));
    assert.equal(typeof discovery.interventionUniverse.coverageRatio, 'number');

    const candidates = discovery.candidates || [];
    const relevant = candidates.filter(candidate => candidateRelevant(problem, candidate, workspace));
    const productionRelevant = candidates.filter(candidate => interventionMatchesProblem(problem, candidate, workspace));
    // Match the production relevance gate: descriptions may support an otherwise weak title.
    // Keep title-only counts separately so weakly named records remain visible diagnostically.
    const titleOnlyActionable = candidates.filter(candidate => isActionableInterventionTitle(candidate.name, candidate.discoveryText));
    const actionable = candidates.filter(candidate => isActionableInterventionTitle(candidate.name, candidate.discoveryText, { allowDescriptionSignals: true }));
    const descriptionSupportedActionable = candidates.filter(candidate =>
      !isActionableInterventionTitle(candidate.name, candidate.discoveryText) &&
      isActionableInterventionTitle(candidate.name, candidate.discoveryText, { allowDescriptionSignals: true })
    );
    const expectedTerms = taxonomyTerms(problem, workspace).map(term => term.toLowerCase());
    const expectedClassHits = candidates.filter(candidate => expectedTerms.some(term => String(candidate.name + ' ' + candidate.discoveryText).toLowerCase().includes(term))).length;
    const families = new Set(candidates.flatMap(candidate => candidate.interventionFamily || []));
    const expectedFamilies = expectedInterventionFamilies(problem, workspace);
    const expectedFamilyHits = expectedFamilies.filter(family => families.has(family));
    const sourceAttempts = discovery.sourceSearches.flatMap(search => search.attempts || []);
    const catalogAttempts = sourceAttempts.filter(attempt => attempt.extractionDiagnostics);
    const extractionRejections = {};
    const sourceFailureClasses = {};
    for (const attempt of catalogAttempts) {
      for (const [reason, count] of Object.entries(attempt.extractionDiagnostics.rejectionReasons || {})) {
        extractionRejections[reason] = (extractionRejections[reason] || 0) + count;
      }
    }
    for (const attempt of sourceAttempts.filter(item => item.status === 'search-failed')) {
      const failureClass = attempt.failureClass || 'unclassified';
      sourceFailureClasses[failureClass] = (sourceFailureClasses[failureClass] || 0) + 1;
    }
    const discoveryStages = {
      sourceCount: discovery.sourceSearches.length,
      queryAttempts: sourceAttempts.length,
      retrievalFailures: sourceAttempts.filter(attempt => attempt.status === 'search-failed').length,
      failedSources: discovery.sourceSearches.filter(search => search.status === 'search-failed').map(search => search.sourceId),
      sourceFailureClasses,
      providerFailureDiagnostics: summarizeProviderFailures(discovery.sourceSearches),
      successfulQueriesWithNoRecords: sourceAttempts.filter(attempt => attempt.status !== 'search-failed' && attempt.recordsConsidered === 0).length,
      catalogQueries: catalogAttempts.length,
      catalogRecordsConsidered: catalogAttempts.reduce((sum, attempt) => sum + (attempt.recordsConsidered || 0), 0),
      catalogRecordsWithCandidates: catalogAttempts.reduce((sum, attempt) => sum + (attempt.extractionDiagnostics.recordsWithCandidates || 0), 0),
      catalogExtractedCandidates: catalogAttempts.reduce((sum, attempt) => sum + (attempt.extractedCandidates || 0), 0),
      catalogRejectedByRelevance: catalogAttempts.reduce((sum, attempt) => sum + (attempt.rejectedByRelevance || 0), 0),
      extractionRejections
    };

    // Discovery must remain discovery: no causal effects or recommendation can leak in here.
    assert.ok(candidates.every(candidate => candidate.discovery?.leadOnly === true));
    assert.ok(candidates.every(candidate => candidate.discovery?.effectsImported === false));
    assert.equal(discovery.interventionUniverse.recommendationEligible, false);

    let evidence = null;
    if (candidates[0]) {
      evidence = await discoverCandidateUniverseEvidence({ problem, candidates, rows: 3, maxCandidates: 2, fetchImpl });
      assert.equal(evidence.recommendationEligible, false);
      assert.equal(evidence.effectsImported, false);
      assert.ok(evidence.candidateEvidence.every(result => result.sourceSearches.length >= 2));
      assert.ok(evidence.candidateEvidence.every(result => result.evidenceLeads.every(lead => lead.evidenceLeadOnly === true)));
      assert.ok(evidence.candidateEvidence.every(result => result.evidenceLeads.every(lead => lead.causalEffectImported === false)));
    }

    const relevanceRatio = candidates.length ? relevant.length / candidates.length : 0;
    const evidenceResults = evidence?.candidateEvidence || [];
    const evidenceCompleteCandidate = evidenceResults.find(result => result.evidenceSufficiency?.independentSourceCount >= 2);
    const independentEvidenceSources = evidenceCompleteCandidate ? evidenceCompleteCandidate.evidenceSufficiency.independentSourceCount : 0;
    const evidenceLeads = evidenceResults.reduce((count, result) => count + (result.evidenceLeads?.length || 0), 0);

    let grade = 'BLOCKED';
    if (candidates.length > 0 && actionable.length === candidates.length && relevanceRatio >= 0.5 && expectedClassHits > 0 && independentEvidenceSources >= 2 && evidenceLeads > 0 && families.size >= 2) {
      grade = 'STRONG';
    } else if (candidates.length > 0 && relevant.length > 0) {
      grade = 'USEFUL-INCOMPLETE';
    }

    return {
      workspace, jurisdiction, problem,
      candidateCount: candidates.length,
      actionableCount: actionable.length,
      titleOnlyActionableCount: titleOnlyActionable.length,
      descriptionSupportedActionableCount: descriptionSupportedActionable.length,
      expectedClassHits,
      expectedFamilyHits: expectedFamilyHits.length,
      expectedFamilyCoverage: expectedFamilies.length ? Number((expectedFamilyHits.length / expectedFamilies.length).toFixed(2)) : 1,
      relevantCount: relevant.length,
      relevanceRatio: Number(relevanceRatio.toFixed(2)),
      productionRelevantCount: productionRelevant.length,
      productionRelevanceRatio: Number((candidates.length ? productionRelevant.length / candidates.length : 0).toFixed(2)),
      candidateQualityDefects: candidates.length - actionable.length,
      interventionFamilies: [...families],
      topCandidates: candidates.slice(0, 5).map(c => c.name),
      evidenceLeads,
      independentEvidenceSources,
      evidenceComplete: evidence?.evidenceComplete ?? false,
      grade,
      discoveryState: discovery.interventionUniverse.stoppingReason,
      discoveryStages
    };
  }));

  const counts = Object.fromEntries(['STRONG','USEFUL-INCOMPLETE','BLOCKED'].map(g => [g, results.filter(r => r.grade === g).length]));
  const totalCandidates = results.reduce((n, r) => n + r.candidateCount, 0);
  const avgCandidates = totalCandidates / results.length;
  const evidenceBackedCases = results.filter(r => r.independentEvidenceSources >= 2 && r.evidenceLeads > 0).length;
  const stageTotals = results.reduce((total, result) => {
    for (const key of ['sourceCount','queryAttempts','retrievalFailures','successfulQueriesWithNoRecords','catalogQueries','catalogRecordsConsidered','catalogRecordsWithCandidates','catalogExtractedCandidates','catalogRejectedByRelevance']) {
      total[key] += result.discoveryStages[key] || 0;
    }
    for (const [reason, count] of Object.entries(result.discoveryStages.extractionRejections)) {
      total.extractionRejections[reason] = (total.extractionRejections[reason] || 0) + count;
    }
    for (const [failureClass, count] of Object.entries(result.discoveryStages.sourceFailureClasses)) {
      total.sourceFailureClasses[failureClass] = (total.sourceFailureClasses[failureClass] || 0) + count;
    }
    for (const [provider, diagnostics] of Object.entries(result.discoveryStages.providerFailureDiagnostics)) {
      const aggregate = total.providerFailureDiagnostics[provider] || (total.providerFailureDiagnostics[provider] = { failures: 0, statusCounts: {}, reasonCounts: {}, retryAfterCount: 0, maxRetryAfterMs: 0 });
      aggregate.failures += diagnostics.failures;
      aggregate.retryAfterCount += diagnostics.retryAfterCount;
      aggregate.maxRetryAfterMs = Math.max(aggregate.maxRetryAfterMs, diagnostics.maxRetryAfterMs);
      for (const [status, count] of Object.entries(diagnostics.statusCounts)) aggregate.statusCounts[status] = (aggregate.statusCounts[status] || 0) + count;
      for (const [reason, count] of Object.entries(diagnostics.reasonCounts)) aggregate.reasonCounts[reason] = (aggregate.reasonCounts[reason] || 0) + count;
    }
    return total;
  }, { sourceCount: 0, queryAttempts: 0, retrievalFailures: 0, successfulQueriesWithNoRecords: 0, catalogQueries: 0, catalogRecordsConsidered: 0, catalogRecordsWithCandidates: 0, catalogExtractedCandidates: 0, catalogRejectedByRelevance: 0, extractionRejections: {}, sourceFailureClasses: {}, providerFailureDiagnostics: {} });
  stageTotals.averageQueriesPerProblem = Number((stageTotals.queryAttempts / results.length).toFixed(2));
  stageTotals.casesWithAllQueriesFailed = results.filter(result => result.discoveryStages.queryAttempts > 0 && result.discoveryStages.retrievalFailures === result.discoveryStages.queryAttempts).length;
  stageTotals.casesWithCatalogRecordsButNoExtraction = results.filter(result => result.discoveryStages.catalogRecordsConsidered > 0 && result.discoveryStages.catalogExtractedCandidates === 0).length;
  stageTotals.casesWithCatalogExtractionButNoRelevantCandidate = results.filter(result => result.discoveryStages.catalogExtractedCandidates > 0 && result.discoveryStages.catalogRejectedByRelevance === result.discoveryStages.catalogExtractedCandidates).length;

  assert.equal(results.length, CASES.length);
  assert.ok(results.every(r => r.grade !== undefined));
  if (capture) {
    const destination = path.resolve(capturePath);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    const fixture = capture.exportCapture({
      benchmark: 'VIDIK Insight Quality Battery v2 — 100-problem generalization',
      baseline: 'Data.gov v4 and provider-paced acquisition baseline',
      commit: process.env.GITHUB_SHA || null,
      nodeVersion: process.version,
      benchmarkResultSha256: benchmarkResultDigest(results),
      benchmarkCaseDigests: benchmarkResultEntries(results)
    });
    const omissionCounts = fixture.records.reduce((counts, record) => {
      if (!record.replayable) counts[record.omissionReason || 'unknown'] = (counts[record.omissionReason || 'unknown'] || 0) + 1;
      return counts;
    }, {});
    console.log(JSON.stringify({ discoveryCaptureDiagnostic: true, complete: fixture.complete, records: fixture.records.length, limits: fixture.limits, storedBodyBytes: fixture.storedBodyBytes, droppedRecords: fixture.droppedRecords, omissionCounts, omittedExamples: fixture.records.filter(record => !record.replayable).slice(0, 5).map(record => ({ sequence: record.sequence, bodyByteLength: record.bodyByteLength, omissionReason: record.omissionReason, host: (() => { try { return new URL(record.url).host; } catch { return 'invalid-url'; } })() })) }));
    assert.equal(fixture.complete, true, 'live discovery capture must be complete before replay');
    assert.equal(fixture.droppedRecords, 0, 'live discovery capture must not drop records');
    await fs.writeFile(destination, JSON.stringify(fixture), { mode: 0o600 });
    console.log(JSON.stringify({ discoveryCapture: destination, complete: fixture.complete, records: fixture.records.length, storedBodyBytes: fixture.storedBodyBytes, droppedRecords: fixture.droppedRecords, omissionCounts }));
  }
  if (replayPath) {
    const report = fetchImpl.replayReport();
    const expectedDigest = replayFixture.metadata?.benchmarkResultSha256;
    assert.match(String(expectedDigest || ''), /^[a-f0-9]{64}$/, 'capture fixture is missing its benchmark result digest');
    const actualDigest = benchmarkResultDigest(results);
    if (actualDigest !== expectedDigest) {
      const expectedCases = replayFixture.metadata?.benchmarkCaseDigests || [];
      const actualCases = benchmarkResultEntries(results);
      const expectedByKey = new Map(expectedCases.map(item => [item.key, item.sha256]));
      const actualByKey = new Map(actualCases.map(item => [item.key, item.sha256]));
      const differingCases = [...new Set([...expectedByKey.keys(), ...actualByKey.keys()])]
        .filter(key => expectedByKey.get(key) !== actualByKey.get(key))
        .map(key => ({ key, expected: expectedByKey.get(key) || null, actual: actualByKey.get(key) || null }));
      console.error(JSON.stringify({ replayDigestMismatch: true, expectedDigest, actualDigest, differingCaseCount: differingCases.length, differingCases: differingCases.slice(0, 25) }));
    }
    assert.equal(actualDigest, expectedDigest, 'deterministic replay benchmark output differs from the captured run');
    // Some providers expose optional/retry branches that may not be traversed on
    // replay. Every request actually made must still match a captured response;
    // the result digest is the strict determinism contract, not unused queue count.
    console.log(JSON.stringify({ discoveryReplay: report, benchmarkResultSha256: expectedDigest }));
  }
  // Quality grades are findings, not pass/fail assertions. A zero-STRONG result is intentionally reportable evidence that the insight layer needs work.
  console.log(JSON.stringify({
    battery: 'VIDIK Insight Quality Battery v2 — 100-problem generalization',
    cases: results.length,
    gradeCounts: counts,
    averageCandidatesPerProblem: Number(avgCandidates.toFixed(2)),
    averageActionableRatio: Number((results.reduce((n,r) => n + (r.candidateCount ? r.actionableCount/r.candidateCount : 0),0)/results.length).toFixed(2)),
    casesWithExpectedInterventionClassHit: results.filter(r => r.expectedClassHits > 0).length,
    casesWithExpectedFamilyCoverage: results.filter(r => r.expectedFamilyHits > 0).length,
    averageExpectedFamilyCoverage: Number((results.reduce((n,r) => n + r.expectedFamilyCoverage, 0) / results.length).toFixed(2)),
    casesWithTwoIndependentEvidenceSources: evidenceBackedCases,
    casesWithNoCandidates: counts.BLOCKED,
    casesWithPerfectProductionRelevance: results.filter(r => r.candidateCount > 0 && r.productionRelevanceRatio === 1).length,
    casesWithProductionRelevanceGaps: results.filter(r => r.productionRelevanceRatio < 1).length,
    totalCandidateQualityDefects: results.reduce((n,r) => n + r.candidateQualityDefects, 0),
    discoveryStageTotals: stageTotals,
    note: 'Grades are automated triage, not expert semantic judgments. STRONG means the returned universe is relevant by domain-term checks, diversified, and has independent evidence leads; USEFUL-INCOMPLETE means an inspectable universe exists but one or more quality dimensions remain weak; BLOCKED means no relevant candidate universe was produced.'
  }, null, 2));
  console.log(JSON.stringify(results, null, 2));
});


// Literature discovery may legitimately surface a taxonomy intervention term through an exact
// source query even when the paper title uses different wording. The lead must remain auditable
// and discovery-only; this guards against the UK digital-access live failure without weakening
// the candidate/effect authority boundary.
test('literature query-backed intervention leads retain auditable source provenance', async () => {
  const { extractOpenAlexInterventionLeads } = require('../js/source-driven-intervention-discovery');
  const source = { sourceId: 'openalex-works', jurisdiction: 'international', domain: 'causal-evidence' };
  const leads = extractOpenAlexInterventionLeads({ results: [{ id: 'https://openalex.org/W1', display_name: 'Digital divide policy evaluation of broadband subsidy to improve digital access' }] }, source, 'reduce digital access gaps', 'research', 'reduce digital access gaps broadband subsidy');
  assert.ok(leads.length > 0);
  assert.equal(leads[0].name, 'broadband subsidy');
  const unrelated = extractOpenAlexInterventionLeads(
    { results: [{ id: 'https://openalex.org/W2', display_name: 'Quantum materials characterization methods' }] },
    source,
    'reduce digital access gaps',
    'research',
    'reduce digital access gaps broadband subsidy'
  );
  assert.equal(unrelated.length, 0, 'unrelated literature must not manufacture an intervention lead');
  const candidateOnly = extractOpenAlexInterventionLeads(
    { results: [{ id: 'https://openalex.org/W4', display_name: 'Broadband subsidy cost effectiveness analysis' }] },
    source,
    'reduce digital access gaps',
    'research',
    'reduce digital access gaps broadband subsidy'
  );
  assert.equal(candidateOnly.length, 0, 'candidate term plus generic economic relevance must not satisfy problem relevance');
  const municipalLiterature = extractOpenAlexInterventionLeads({ results: [{ id: 'https://openalex.org/W3', display_name: 'Digital divide policy evaluation of broadband subsidy to improve digital access' }] }, source, 'reduce digital access gaps', 'municipal', 'reduce digital access gaps broadband subsidy');
  assert.equal(municipalLiterature[0]?.name, 'broadband subsidy');
  assert.notEqual(municipalLiterature[0]?.name, 'Digital divide policy evaluation', 'paper titles must never become intervention candidate names');
  assert.equal(leads[0].discovery.leadOnly, true);
  assert.equal(leads[0].discovery.effectsImported, false);
  assert.equal(leads[0].discovery.provenance[0].discoveryQuery, 'reduce digital access gaps broadband subsidy');
  assert.equal(leads[0].discovery.provenance[0].relevanceStatus, 'query-match');
});

// Insight-quality battery remains intentionally diagnostic: weak semantic results are findings, not masked pass conditions.

// rerun after discovery syntax correction

// trigger after extraction syntax fix


test('evidence search ladder retains both independent providers and bounded per-source expansion', async () => {
  const { discoverCandidateEvidence } = require('../js/source-driven-evidence-discovery');
  const candidate = {
    id: 'candidate:test-violence',
    name: 'Focused Deterrence',
    discoveryText: 'focused deterrence group violence intervention',
    interventionFamily: ['public-safety']
  };
  const result = await discoverCandidateEvidence({
    problem: 'reduce violent crime',
    candidate,
    fetchImpl: async url => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      arrayBuffer: async () => Buffer.from(url.includes('eutils.ncbi.nlm.nih.gov')
        ? JSON.stringify({ esearchresult: { idlist: ['1'] } })
        : JSON.stringify({ results: [{ id: 'W1', display_name: 'Focused Deterrence Group Violence Intervention' }] }))
    })
  });
  assert.ok(result.sourceDiagnostics['openalex-works']);
  assert.ok(result.sourceDiagnostics['pubmed-eutils']);
  assert.ok(result.diversifiedQueries.length <= 10);
  assert.ok(result.sourceSearches.some(s => s.sourceId === 'openalex-works'));
  assert.ok(result.sourceSearches.some(s => s.sourceId === 'pubmed-eutils'));
});



test('mechanism and administrative discovery pivots use working domain boundaries', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const business = mod.buildDiscoveryQueries('reduce customer churn', 'business');
  const enterprise = mod.buildDiscoveryQueries('reduce procurement cycle time', 'enterprise');
  assert.ok(business.some(q => /customer churn.*retention program/i.test(q)), 'business retention pivot did not reach query planning');
  assert.ok(enterprise.some(q => /procurement cycle time.*workflow|procurement cycle time.*process/i.test(q)), 'enterprise process pivot did not reach query planning');
});

test('literature fallback inherits bounded class and mechanism coverage layers', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  const queries = mod.buildLiteratureFallbackQueries('reduce procurement cycle time', 'enterprise');
  assert.ok(queries.length <= 18);
  assert.ok(queries.some(q => /procurement process redesign|procurement workflow automation|e-procurement/i.test(q)));
  assert.ok(queries.some(q => /workflow automation|process redesign/i.test(q)));
});

test('adaptive intervention discovery is per-source, bounded, and exposes why it stopped', () => {
  const mod = require('../js/source-driven-intervention-discovery');
  assert.equal(mod.DISCOVERY_MAX_QUERIES_PER_SOURCE, 18);
  assert.equal(mod.DISCOVERY_MIN_UNIQUE_CANDIDATES, 5);
  assert.equal(mod.DISCOVERY_TARGET_FAMILY_COVERAGE, 0.75);
  const queries = mod.buildDiscoveryQueries('reduce violent crime','municipal');
  assert.ok(queries.length <= mod.DISCOVERY_MAX_QUERIES_PER_SOURCE);
  assert.ok(queries.some(q => /violence interruption|focused deterrence|hot spot policing/i.test(q)));
  assert.ok(queries.some(q => /crime/i.test(q)));
});

test('Campbell review indexes remain catalogued but are not falsely treated as executable evidence APIs', () => {
  const { SOURCE_REGISTRY } = require('../js/source-registry');
  const { canonicalSource, buildCkanSearchUrl, buildGovUkSearchUrl } = require('../js/source-driven-intervention-discovery');
  const campbell = SOURCE_REGISTRY.find(source => source.sourceId === 'campbell-evidence');
  const crime = SOURCE_REGISTRY.find(source => source.sourceId === 'campbell-crime-justice');
  assert.ok(campbell);
  assert.ok(crime);
  assert.equal(campbell.accessMethod, 'review-index');
  assert.equal(crime.accessMethod, 'review-index');
  assert.equal(canonicalSource(campbell).sourceId, 'campbell-evidence');
  assert.throws(() => buildCkanSearchUrl(campbell, 'violent crime'), /unsupported-ckan-intervention-source/);
  assert.throws(() => buildGovUkSearchUrl(campbell, 'violent crime'), /unsupported-govuk-intervention-source/);
});


test('Crossref supporting literature improves provider diversity without becoming causal identification', () => {
  const mod = require('../js/source-driven-evidence-discovery');
  assert.ok(mod.EVIDENCE_SOURCE_IDS.has('crossref-works'));
  assert.equal(mod.EVIDENCE_SOURCE_FAMILIES['crossref-works'], 'bibliographic-metadata-index');
  assert.equal(mod.EVIDENCE_CAUSAL_SOURCE_IDS.has('crossref-works'), false);
  const source = { sourceId: 'crossref-works', jurisdiction: 'international', domain: 'causal-evidence' };
  const leads = mod.extractEvidenceLeads({
    message: { items: [{
      DOI: '10.1234/example',
      title: ['Focused deterrence evaluation'],
      abstract: '<jats:p>Focused deterrence reduced serious violence in the study population.</jats:p>'
    }] }
  }, source, {
    id: 'candidate:focused',
    name: 'Focused Deterrence',
    discoveryText: 'focused deterrence serious violence',
    interventionFamily: ['public-safety']
  }, 'reduce violent crime');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].sourceFamily, 'bibliographic-metadata-index');
  assert.equal(leads[0].sourceRole, 'supporting-literature-index');
  assert.equal(leads[0].causalEffectImported, false);
});


test('literature fallback never turns an arbitrary query suffix into a fake intervention name', () => {
  const { extractOpenAlexInterventionLeads, extractCrossrefInterventionLeads } = require('../js/source-driven-intervention-discovery');
  const source = { sourceId: 'openalex-works', jurisdiction: 'international', domain: 'causal-evidence' };
  const payload = { results: [{ id: 'W-query', display_name: 'Evaluation of a real cooling intervention' }] };
  const leads = extractOpenAlexInterventionLeads(payload, source, 'reduce extreme heat illness', 'research', 'reduce extreme heat illness a completely arbitrary invented phrase');
  assert.ok(leads.every(lead => !/a completely arbitrary invented phrase/i.test(lead.name)));
  const crossref = { sourceId: 'crossref-works', jurisdiction: 'international', domain: 'causal-evidence' };
  const crossrefLeads = extractCrossrefInterventionLeads({
    message: { items: [{ DOI: '10.1234/heat', title: ['Cooling centre evaluation'], abstract: '<jats:p>Cooling centre implementation was evaluated.</jats:p>' }] }
  }, crossref, 'reduce extreme heat illness', 'research', 'reduce extreme heat illness cooling centre');
  assert.ok(crossrefLeads.some(lead => lead.name === 'cooling centre'));
  assert.ok(crossrefLeads.every(lead => lead.discovery.leadOnly === true && lead.discovery.effectsImported === false));
});

test('cross-domain records do not survive relevance filtering on generic shared nouns', () => {
  const { interventionMatchesProblem } = require('../js/source-driven-intervention-discovery');
  assert.equal(interventionMatchesProblem('improve data governance', { name: 'Academy trusts: governance', discoveryText: 'governance guidance for schools' }, 'enterprise'), false);
  assert.equal(interventionMatchesProblem('improve emergency response coordination', { name: 'National assessment of harmful algal bloom preparedness', discoveryText: 'preparedness and future needs' }, 'enterprise'), false);
  assert.equal(interventionMatchesProblem('reduce accessibility barriers in digital services', { name: 'A Review of the Measures to Address Prostitution Initiative', discoveryText: 'review of a public initiative' }, 'enterprise'), false);
  assert.equal(interventionMatchesProblem('improve remote service delivery', { name: 'Legal aid service delivery by type of lawyer', discoveryText: 'legal aid delivery research' }, 'enterprise'), false);
});

test('blocked-case recall lanes are explicit, source-backed, and semantically aligned', () => {
  const blockedLanes = [
    ['municipal','reduce traffic congestion','traffic signal timing'],
    ['municipal','reduce gun violence','focused deterrence'],
    ['municipal','reduce school absenteeism','attendance mentoring'],
    ['business','reduce delivery delays','route optimization'],
    ['business','increase employee training completion','learning management system'],
    ['community','reduce social isolation among seniors','befriending program'],
    ['community','increase access to affordable housing','rental assistance'],
    ['community','reduce youth violence','youth violence interruption'],
    ['community','improve disaster preparedness','community emergency preparedness'],
    ['community','reduce heat exposure','cooling centre'],
    ['community','reduce wildfire evacuation barriers','wildfire evacuation support'],
    ['community','improve rural healthcare access','mobile clinic'],
    ['research','evaluate interventions to reduce homelessness','housing first'],
    ['research','study effective heat-health interventions','cooling centre'],
    ['research','study interventions to reduce pedestrian injuries','traffic calming'],
    ['research','study workforce displacement from automation','worker transition'],
    ['research','study wildfire smoke mitigation','smoke filtration'],
    ['research','study interventions to improve rural mobility','demand responsive transit'],
    ['enterprise','reduce digital access gaps','digital inclusion'],
    ['enterprise','reduce cybersecurity incident risk','zero trust'],
    ['enterprise','reduce procurement cycle time','procurement process redesign'],
    ['enterprise','reduce regulatory compliance delays','compliance automation'],
    ['enterprise','reduce infrastructure maintenance backlog','preventive maintenance'],
    ['municipal','reduce extreme heat illness','cooling centre']
  ];
  for (const [workspace, problem, anchor] of blockedLanes) {
    const queries = buildDiscoveryQueries(problem, workspace);
    assert.ok(queries.some(query => query.toLowerCase() === anchor.toLowerCase() || query.toLowerCase().includes(' ' + anchor.toLowerCase())), workspace + ': missing recall anchor for ' + problem);
    assert.equal(interventionMatchesProblem(problem, { name: anchor, discoveryText: anchor }, workspace), true, workspace + ': recall anchor rejected for ' + problem);
  }
});

