'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runEvidencePipeline } = require('./pipeline');

const SOURCE = {
  sourceId: 'ca-program-discovery',
  provider: 'Government of Canada Open Government Portal',
  jurisdiction: 'CA',
  domain: 'intervention-universe',
  tier: 'official_machine_readable',
  accessMethod: 'ckan-action-api',
  url: 'https://open.canada.ca/data/en/api/3/action/package_search?q='
};

const CASES = [
  { problem: 'reduce violent crime', key: 'crime', mechanisms: ['retaliation risk', 'youth opportunity'], terms: ['community violence intervention', 'youth employment'] },
  { problem: 'reduce pedestrian injuries', key: 'pedestrian', mechanisms: ['vehicle speed', 'intersection conflict'], terms: ['protected intersection', 'speed management'] },
  { problem: 'reduce emergency department overcrowding', key: 'emergency', mechanisms: ['avoidable emergency visits', 'care navigation'], terms: ['community paramedicine', 'urgent care diversion'] },
  { problem: 'reduce homelessness', key: 'homeless', mechanisms: ['housing instability', 'income insecurity'], terms: ['rapid rehousing', 'supportive housing'] },
  { problem: 'reduce food insecurity', key: 'food', mechanisms: ['food affordability', 'food access'], terms: ['food voucher', 'community food hub'] },
  { problem: 'reduce extreme heat illness', key: 'heat', mechanisms: ['indoor heat exposure', 'lack of cooling access'], terms: ['cooling centre', 'home cooling retrofit'] },
  { problem: 'reduce traffic congestion', key: 'traffic', mechanisms: ['single occupancy vehicle demand', 'intersection delay'], terms: ['bus priority', 'transit signal priority'] },
  { problem: 'reduce residential energy burden', key: 'energy', mechanisms: ['building energy inefficiency', 'utility cost burden'], terms: ['home energy retrofit', 'energy assistance'] }
];

const FIXTURES = {
  crime: [
    ['cvi', 'Community violence intervention program', 'Street outreach, violence interruption and victim support reduce retaliatory violence.', ['violent crime','public safety','violence prevention']],
    ['youth', 'Youth employment and mentoring program', 'Paid employment and mentoring provide alternatives for youth at risk of violence.', ['youth','employment','violence prevention']]
  ],
  pedestrian: [
    ['intersection', 'Protected intersection safety improvement program', 'Protected crossings and intersection redesign reduce pedestrian collision risk.', ['pedestrian','road safety','infrastructure']],
    ['speed', 'Speed management and traffic calming program', 'Speed management and traffic calming reduce vehicle speed and pedestrian injury risk.', ['pedestrian','traffic calming','safety']]
  ],
  emergency: [
    ['paramedicine', 'Community paramedicine program', 'Community paramedics provide care at home and reduce avoidable emergency department visits.', ['health','emergency','paramedicine']],
    ['navigation', 'Urgent care navigation and diversion program', 'Care navigation connects patients to appropriate services and reduces avoidable emergency visits.', ['health','care navigation','emergency']]
  ],
  homeless: [
    ['rehousing', 'Rapid rehousing assistance program', 'Housing placement and rental support reduce homelessness and housing instability.', ['housing','homelessness','rental support']],
    ['supportive', 'Permanent supportive housing program', 'Long-term housing with wraparound services supports people experiencing homelessness.', ['housing','homelessness','supportive housing']]
  ],
  food: [
    ['voucher', 'Community food voucher program', 'Food vouchers improve affordability and access to nutritious food.', ['food','food insecurity','voucher']],
    ['hub', 'Community food hub and distribution program', 'Local food hubs improve reliable access to affordable food.', ['food','food access','community']]
  ],
  heat: [
    ['cooling', 'Public cooling centre network', 'Cooling centres reduce heat exposure for residents during extreme heat events.', ['heat','cooling','public health']],
    ['retrofit', 'Home cooling retrofit assistance program', 'Home cooling upgrades reduce indoor heat exposure and heat illness risk.', ['heat','housing','cooling']]
  ],
  traffic: [
    ['bus', 'Bus priority corridor implementation program', 'Dedicated bus lanes improve transit travel time and reduce congestion.', ['transit','congestion','transportation']],
    ['signals', 'Transit signal priority program', 'Signal priority reduces intersection delay and improves transit reliability.', ['transit','traffic','infrastructure']]
  ],
  energy: [
    ['retrofit', 'Low-income home energy retrofit program', 'Building upgrades reduce household energy consumption and energy burden.', ['energy','housing','retrofit']],
    ['benefit', 'Household energy assistance benefit program', 'Targeted utility bill assistance reduces energy cost burden for low-income households.', ['energy','income support','utility']]
  ]
};

function responseFor(key) {
  const records = (FIXTURES[key] || []).map(([id,title,notes,tags]) => ({
    id, title, notes, tags: tags.map(name => ({ name }))
  }));
  records.push({
    id: 'decoy-dashboard',
    title: 'Municipal statistics and dashboard',
    notes: 'Administrative statistics and monitoring dashboard, not an intervention.',
    tags: [{ name: 'statistics' }, { name: 'dashboard' }]
  });
  return { result: { results: records } };
}

function mockResponse(value) {
  const bytes = Buffer.from(JSON.stringify(value));
  return {
    ok: true, status: 200,
    headers: { get: key => key === 'content-type' ? 'application/json' : null },
    arrayBuffer: async () => bytes
  };
}

test('integrated discovery pipeline runs all six streams across an 8-case blind-style sample', async () => {
  const summaries = [];
  for (const scenario of CASES) {
    const fetchImpl = async () => mockResponse(responseFor(scenario.key));
    const result = await runEvidencePipeline({
      problem: scenario.problem,
      geography: 'Ottawa, Canada',
      jurisdiction: 'CA',
      mechanisms: scenario.mechanisms,
      localTerms: scenario.terms,
      source: SOURCE,
      fetchImpl,
      graphEdges: [{
        fromName: FIXTURES[scenario.key][0][1],
        to: 'linked-implementation-record-' + scenario.key,
        type: 'implementation-report'
      }]
    });

    assert.ok(result.requirements.length >= 10, scenario.problem + ': requirements were not compiled');
    assert.equal(result.interventionPlan.length, 6, scenario.problem + ': intervention-first lanes missing');
    assert.equal(result.mechanismPlan.length, scenario.mechanisms.length, scenario.problem + ': mechanism lanes missing');
    assert.ok(result.retrievalPlan.length >= 5, scenario.problem + ': retrieval tournament arms missing');
    assert.ok(result.quality.candidateCount >= 1, scenario.problem + ': production discovery returned no candidates');
    assert.equal(result.quality.actionableLeadCount, result.quality.candidateCount, scenario.problem + ': non-actionable records leaked into the lead set');
    assert.ok(result.quality.familyCount >= 1, scenario.problem + ': no intervention family assigned');
    assert.ok(result.graph.expandedNodeCount >= 1, scenario.problem + ': graph expansion did not traverse linked implementation evidence');
    assert.ok(result.evidenceAtoms.length >= 1, scenario.problem + ': no evidence atoms extracted');
    assert.ok(result.evidenceAtoms.every(atom => atom.effectEstimate === null), scenario.problem + ': unknown effects must remain unknown');
    assert.ok(result.tournament.fused.length >= 1, scenario.problem + ': ranked evidence arms were not fused');
    assert.ok(result.tournament.scoredArms.length >= 1, scenario.problem + ': retrieval arms were not scored');
    assert.ok(result.verification.length >= 1, scenario.problem + ': claims were not checked');
    assert.ok(result.verification.every(claim => claim.status === 'needs-independent-verification'), scenario.problem + ': a lead was incorrectly promoted to verified');
    assert.equal(result.quality.recommendationEligible, false, scenario.problem + ': discovery-only evidence cannot authorize a recommendation');
    summaries.push({
      problem: scenario.problem,
      candidates: result.quality.candidateCount,
      families: result.quality.familyCount,
      atoms: result.quality.evidenceAtomCount,
      graphNodes: result.graph.expandedNodeCount
    });
  }
  assert.equal(summaries.length, 8);
  console.log('RADICAL_PIPELINE_8_CASE_SUMMARY ' + JSON.stringify(summaries));
});
