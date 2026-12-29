'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SOURCE, parseMoney, buildGrantSearchUrl, normalizeGrantRecord,
  groupAgreementVersions, buildEvaluationFollowUpQueries, summarizeFundingRecords
} = require('./normalize');

const sample = {
  ref_number: '199-2019-2020-Q4- CSGC16725277',
  agreement_number: '16725277 #CSGC',
  owner_org: 'casdo-ocena',
  amendment_number: '0',
  amendment_date: '0001-01-01T00:00:00',
  recipient_legal_name: 'Carleton University',
  recipient_operating_name: 'Carleton',
  recipient_type: 'S',
  owner_org_title: 'Accessibility Standards Canada',
  agreement_title_en: 'Transition Into, Within, and Out of Federal Public Service',
  prog_name_en: 'Advancing Accessibility Standards Research',
  prog_purpose_en: 'Support accessibility research.',
  agreement_value: '478593.0',
  agreement_type: 'Grant',
  agreement_start_date: '2020-03-24',
  agreement_end_date: '2021-03-29',
  recipient_province: 'ON',
  recipient_city: 'Ottawa',
  recipient_country: 'CA',
  expected_results_en: 'Research projects help build accessibility standards.',
  description_en: 'The project funds research to identify accessibility barriers.'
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

test('maps official award fields and produces a direct, traceable record URL', () => {
  const result = normalizeGrantRecord(sample);
  assert.equal(result.id, sample.ref_number);
  assert.equal(result.recipient, sample.recipient_legal_name);
  assert.equal(result.recipientType, 'S');
  assert.equal(result.administeringOrganization, 'Accessibility Standards Canada');
  assert.equal(result.departmentId, 'casdo-ocena');
  assert.equal(result.amount.value, 478593);
  assert.equal(result.amount.currency, 'CAD');
  assert.equal(result.amount.basis, 'reported-total-agreement-value');
  assert.equal(result.amendment.version, 'original');
  assert.equal(result.amendment.isAmendment, false);
  assert.equal(result.agreementIdentity.key, 'casdo-ocena:16725277 #CSGC');
  assert.equal(result.aggregationPolicy, 'never-sum-agreement-versions');
  assert.equal(result.source.recordUrl, 'https://search.open.canada.ca/grants/record/casdo-ocena,199-2019-2020-Q4-%20CSGC16725277,current');
  assert.equal(result.expectedOutcome.status, 'expected-not-measured');
  assert.equal(result.evidenceTier, 'discovery-lead');
  assert.equal(result.evidenceStatus, 'potential');
  assert.equal(result.claims.establishesMeasuredOutcome, false);
  assert.equal(result.claims.establishesOutcomeEffect, false);
  assert.equal(result.claims.establishesCostEffectiveness, false);
  assert.equal(result.claims.eligibleForRecommendationEvidence, false);
});

test('does not invent missing amount, recipient, location, dates, or measured outcomes', () => {
  const result = normalizeGrantRecord({ agreement_title_en: 'Community outreach' });
  assert.equal(result.amount, null);
  assert.equal(result.recipient, null);
  assert.deepEqual(result.location, { city: null, province: null, country: null });
  assert.deepEqual(result.period, { start: null, projectedEnd: null });
  assert.equal(result.amendment.version, 'unknown');
  assert.equal(result.claims.establishesMeasuredOutcome, false);
});

test('selects the highest amendment version without summing agreement values', () => {
  const original = { ...sample, amendment_number: '0', agreement_value: '478593.0' };
  const amendment1 = { ...sample, ref_number: 'ref-1', amendment_number: '1', amendment_date: '2021-01-01', agreement_value: '500000.0' };
  const amendment2 = { ...sample, ref_number: 'ref-2', amendment_number: '2', amendment_date: '2021-06-01', agreement_value: '550000.0' };
  const groups = groupAgreementVersions([original, amendment1, amendment2]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].status, 'highest-amendment-number-selected');
  assert.equal(groups[0].currentRecord.amendment.numberNumeric, 2);
  assert.equal(groups[0].amountAggregation, 'not-performed');
  assert.equal(groups[0].versions.length, 3);
});

test('leaves amendment groups unresolved when identity or version numbers are ambiguous', () => {
  const a = { ...sample, owner_org: '', amendment_number: '1' };
  const b = { ...sample, ref_number: 'other-ref', owner_org: '', amendment_number: '2' };
  const groups = groupAgreementVersions([a, b]);
  assert.equal(groups[0].status, 'ambiguous-versions');
  assert.equal(groups[0].currentRecord, null);
});

test('creates bounded evaluation follow-ups from project, programme, and purpose fields', () => {
  const queries = buildEvaluationFollowUpQueries(sample, { maxQueries: 3 });
  assert.ok(queries.length > 0 && queries.length <= 3);
  assert.ok(queries.some(item => /evaluation|outcomes/i.test(item.query)));
  assert.ok(queries.every(item => item.purpose === 'find-independent-evaluation-or-measured-outcome-evidence'));
  assert.ok(queries.every(item => item.doesNotPromoteFundingRecord));
  assert.throws(() => buildEvaluationFollowUpQueries(sample, { maxQueries: 6 }), /grant-follow-up-budget-invalid/);
});

test('summaries count agreements and amendment versions without aggregating money', () => {
  const result = summarizeFundingRecords([
    sample,
    { ...sample, ref_number: 'amended-ref', amendment_number: '1', agreement_value: '500000.0' }
  ]);
  assert.equal(result.diagnostics.totalRecords, 2);
  assert.equal(result.diagnostics.distinctAgreements, 1);
  assert.equal(result.diagnostics.recordsWithAmounts, 2);
  assert.equal(result.diagnostics.amendmentRecords, 1);
  assert.equal(result.diagnostics.amountAggregation, 'not-performed');
  assert.equal(result.diagnostics.distinctRecipients, 1);
  assert.equal(result.diagnostics.verifiedClaims, 0);
});
