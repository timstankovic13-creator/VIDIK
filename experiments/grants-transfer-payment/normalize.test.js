'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SOURCE, parseMoney, buildGrantSearchUrl, normalizeGrantRecord,
  buildEvaluationFollowUpQueries, summarizeFundingRecords
} = require('./normalize');

const sample = {
  ref_number: '123-2025-2026-Q2-00001',
  recipient_legal_name: 'Example Community Organization',
  recipient_operating_name: 'Example Outreach',
  recipient_type: 'N',
  owner_org_title: 'Public Safety Canada',
  agreement_title_en: 'Community violence prevention and youth outreach',
  prog_name_en: 'Crime Prevention Action Fund',
  prog_purpose_en: 'Support community-based prevention and early intervention.',
  agreement_value: '1250000.00',
  foreign_currency_type: 'USD',
  foreign_currency_value: '900000.00',
  agreement_type: 'Contribution',
  agreement_start_date: '2025-04-01',
  agreement_end_date: '2027-03-31',
  recipient_province: 'ON',
  recipient_city: 'Ottawa',
  recipient_country: 'CA',
  expected_results_en: 'Improved community safety and youth engagement.',
  description_en: 'Funding to expand outreach and violence prevention activities.'
};

test('official source contract points to the published dataset and schema', () => {
  assert.equal(SOURCE.id, 'ca-federal-grants-contributions');
  assert.equal(SOURCE.licence, 'Open Government Licence - Canada');
  assert.match(SOURCE.datasetUrl, /432527ab-7aac-45b5-81d6-7597107a7013/);
  assert.match(SOURCE.schemaUrl, /grants\.json/);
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

test('parses monetary values conservatively and rejects ambiguous values', () => {
  assert.equal(parseMoney('$1,250,000.00'), 1250000);
  assert.equal(parseMoney('1250000'), 1250000);
  assert.equal(parseMoney(''), null);
  assert.equal(parseMoney('unknown'), null);
  assert.equal(parseMoney('1,2,3'), null);
});

test('maps award-level fields into funding and implementation context, never measured impact', () => {
  const result = normalizeGrantRecord(sample);
  assert.equal(result.id, sample.ref_number);
  assert.equal(result.recipient, sample.recipient_legal_name);
  assert.equal(result.recipientType, 'N');
  assert.equal(result.administeringOrganization, 'Public Safety Canada');
  assert.equal(result.amount.value, 1250000);
  assert.equal(result.amount.currency, 'CAD');
  assert.equal(result.amount.basis, 'reported-agreement-value');
  assert.equal(result.foreignCurrencyAmount.value, 900000);
  assert.equal(result.foreignCurrencyAmount.currency, 'USD');
  assert.deepEqual(result.location, { city: 'Ottawa', province: 'ON', country: 'CA' });
  assert.equal(result.period.start, '2025-04-01');
  assert.equal(result.period.projectedEnd, '2027-03-31');
  assert.equal(result.expectedOutcome.status, 'expected-not-measured');
  assert.equal(result.evidenceTier, 'discovery-lead');
  assert.equal(result.evidenceStatus, 'potential');
  assert.equal(result.claims.establishesFundingAward, true);
  assert.equal(result.claims.establishesExpectedOutcomeOnly, true);
  assert.equal(result.claims.establishesMeasuredOutcome, false);
  assert.equal(result.claims.establishesOutcomeEffect, false);
  assert.equal(result.claims.establishesCostEffectiveness, false);
  assert.equal(result.claims.eligibleForRecommendationEvidence, false);
  assert.equal(new URL(result.source.recordUrl).searchParams.get('search_text'), sample.ref_number);
});

test('does not invent missing amount, recipient, location, dates, or measured outcomes', () => {
  const result = normalizeGrantRecord({ agreement_title_en: 'Community outreach' });
  assert.equal(result.amount, null);
  assert.equal(result.recipient, null);
  assert.deepEqual(result.location, { city: null, province: null, country: null });
  assert.deepEqual(result.period, { start: null, projectedEnd: null });
  assert.equal(result.claims.establishesMeasuredOutcome, false);
});

test('creates bounded evaluation follow-ups from project, programme, and purpose fields', () => {
  const queries = buildEvaluationFollowUpQueries(sample, { maxQueries: 3 });
  assert.ok(queries.length > 0 && queries.length <= 3);
  assert.ok(queries.some(item => /evaluation|outcomes/i.test(item.query)));
  assert.ok(queries.every(item => item.purpose === 'find-independent-evaluation-or-measured-outcome-evidence'));
  assert.ok(queries.every(item => item.doesNotPromoteFundingRecord));
  assert.throws(() => buildEvaluationFollowUpQueries(sample, { maxQueries: 6 }), /grant-follow-up-budget-invalid/);
});

test('summaries count funding coverage but never manufacture verified claims', () => {
  const result = summarizeFundingRecords([sample, { ...sample, ref_number: 'different', recipient_legal_name: 'Another Recipient' }]);
  assert.equal(result.diagnostics.totalRecords, 2);
  assert.equal(result.diagnostics.recordsWithAmounts, 2);
  assert.equal(result.diagnostics.distinctRecipients, 2);
  assert.equal(result.diagnostics.verifiedClaims, 0);
  assert.equal(result.diagnostics.fundingAmountsAreNotOutcomes, true);
});
