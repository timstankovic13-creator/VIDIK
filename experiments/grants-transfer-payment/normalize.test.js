'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SOURCE, parseCadAmount, buildGrantSearchUrl, normalizeGrantRecord,
  buildEvaluationFollowUpQueries, summarizeFundingRecords
} = require('./normalize');

const sample = {
  ref_number: '123-2025-2026-Q2-00001',
  recipient_name: 'Example Community Organization',
  owner_org_title: 'Public Safety Canada',
  agreement_title_en: 'Community violence prevention and youth outreach',
  prog_name_en: 'Crime Prevention Action Fund',
  prog_purpose_en: 'Support community-based prevention and early intervention.',
  agreement_value: '1250000.00',
  agreement_type: 'Contribution',
  agreement_start_date: '2025-04-01',
  agreement_end_date: '2027-03-31',
  recipient_province: 'Ontario',
  description_en: 'Funding to expand outreach and violence prevention activities.'
};

test('official source contract is explicit and reusable', () => {
  assert.equal(SOURCE.id, 'ca-federal-grants-contributions');
  assert.equal(SOURCE.licence, 'Open Government Licence - Canada');
  assert.match(SOURCE.datasetUrl, /432527ab-7aac-45b5-81d6-7597107a7013/);
});

test('builds bounded official grants search URLs without changing the query', () => {
  const url = new URL(buildGrantSearchUrl('community violence prevention', { page: 2 }));
  assert.equal(url.origin, 'https://search.open.canada.ca');
  assert.equal(url.pathname, '/grants/');
  assert.equal(url.searchParams.get('search_text'), 'community violence prevention');
  assert.equal(url.searchParams.get('page'), '2');
  assert.throws(() => buildGrantSearchUrl(''), /grant-search-query-required/);
  assert.throws(() => buildGrantSearchUrl('crime', { page: 0 }), /grant-search-page-invalid/);
});

test('parses CAD values conservatively and rejects ambiguous or invalid amounts', () => {
  assert.equal(parseCadAmount('$1,250,000.00'), 1250000);
  assert.equal(parseCadAmount('1250000'), 1250000);
  assert.equal(parseCadAmount(''), null);
  assert.equal(parseCadAmount('unknown'), null);
  assert.equal(parseCadAmount('1,2,3'), null);
});

test('maps a federal award into funding and implementation context, never an outcome claim', () => {
  const result = normalizeGrantRecord(sample);
  assert.equal(result.id, sample.ref_number);
  assert.equal(result.recipient, sample.recipient_name);
  assert.equal(result.administeringOrganization, 'Public Safety Canada');
  assert.equal(result.amount.value, 1250000);
  assert.equal(result.amount.currency, 'CAD');
  assert.equal(result.period.start, '2025-04-01');
  assert.equal(result.period.end, '2027-03-31');
  assert.equal(result.evidenceTier, 'discovery-lead');
  assert.equal(result.evidenceStatus, 'potential');
  assert.equal(result.claims.establishesFundingAward, true);
  assert.equal(result.claims.establishesOutcomeEffect, false);
  assert.equal(result.claims.establishesCostEffectiveness, false);
  assert.equal(result.claims.eligibleForRecommendationEvidence, false);
  assert.match(result.source.recordUrl, /123-2025-2026-Q2-00001/);
});

test('does not invent missing amount, recipient, dates, or currency', () => {
  const result = normalizeGrantRecord({ agreement_title_en: 'Community outreach' });
  assert.equal(result.amount, null);
  assert.equal(result.recipient, null);
  assert.deepEqual(result.period, { start: null, end: null });
  assert.equal(result.claims.establishesOutcomeEffect, false);
});

test('creates bounded evaluation follow-ups from funding records', () => {
  const queries = buildEvaluationFollowUpQueries(sample, { maxQueries: 3 });
  assert.ok(queries.length > 0 && queries.length <= 3);
  assert.ok(queries.some(item => /evaluation|outcomes/i.test(item.query)));
  assert.ok(queries.every(item => item.purpose === 'find-independent-evaluation-or-measured-outcome-evidence'));
  assert.ok(queries.every(item => item.doesNotPromoteFundingRecord));
  assert.throws(() => buildEvaluationFollowUpQueries(sample, { maxQueries: 6 }), /grant-follow-up-budget-invalid/);
});

test('summaries count records and coverage but never manufacture verified claims', () => {
  const result = summarizeFundingRecords([sample, { ...sample, ref_number: 'different', recipient_name: 'Another Recipient' }]);
  assert.equal(result.diagnostics.totalRecords, 2);
  assert.equal(result.diagnostics.recordsWithAmounts, 2);
  assert.equal(result.diagnostics.distinctRecipients, 2);
  assert.equal(result.diagnostics.verifiedClaims, 0);
  assert.equal(result.diagnostics.fundingAmountsAreNotOutcomes, true);
});
