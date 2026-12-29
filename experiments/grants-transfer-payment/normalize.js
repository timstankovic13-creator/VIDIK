'use strict';

// Experimental adapter only. Federal transfer-payment awards describe funding
// and implementation context; they are not outcome evaluations or proof of impact.
const SOURCE = Object.freeze({
  id: 'ca-federal-grants-contributions',
  title: 'Proactive Disclosure - Grants and Contributions',
  publisher: 'Treasury Board of Canada Secretariat',
  jurisdiction: 'CA',
  licence: 'Open Government Licence - Canada',
  datasetUrl: 'https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013',
  searchUrl: 'https://search.open.canada.ca/grants/'
});

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function first(record, keys) {
  for (const key of keys) {
    const value = clean(record?.[key]);
    if (value) return value;
  }
  return null;
}

function parseCadAmount(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = clean(value);
  if (!raw) return null;
  const normalized = raw.replace(/[,$\s]/g, '');
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}

function buildGrantSearchUrl(query, { page = 1, sort = 'agreement_start_date desc' } = {}) {
  const text = clean(query);
  if (!text) throw new Error('grant-search-query-required');
  if (!Number.isInteger(page) || page < 1 || page > 1000) throw new Error('grant-search-page-invalid');
  const url = new URL(SOURCE.searchUrl);
  url.searchParams.set('search_text', text);
  url.searchParams.set('page', String(page));
  url.searchParams.set('sort', sort);
  return url.toString();
}

function normalizeGrantRecord(record = {}) {
  const reference = first(record, ['ref_number', 'reference_number', 'agreement_number']);
  const title = first(record, ['agreement_title_en', 'agreement_title_fr', 'agreement_title', 'agreement']);
  const program = first(record, ['prog_name_en', 'program_name_en', 'program_name', 'prog_purpose_en', 'program_purpose_en']);
  const purpose = first(record, ['prog_purpose_en', 'program_purpose_en', 'prog_purpose_fr', 'program_purpose_fr']);
  const description = first(record, ['description_en', 'description_fr', 'description', 'additional_information_en']);
  const recipient = first(record, ['recipient_name', 'recipient']);
  const organization = first(record, ['owner_org_title', 'organization', 'department']);
  const location = first(record, ['recipient_province', 'province', 'recipient_location', 'location']);
  const amount = parseCadAmount(record.agreement_value ?? record.agreement_value_cad ?? record.amount);
  const currency = first(record, ['foreign_currency_type']) || 'CAD';
  const startDate = first(record, ['agreement_start_date', 'start_date']);
  const endDate = first(record, ['agreement_end_date', 'end_date']);
  const agreementType = first(record, ['agreement_type', 'agreement_type_en']);
  const text = [title, program, purpose, description].filter(Boolean).join(' ');
  return {
    id: reference || null,
    source: { ...SOURCE, recordUrl: reference ? SOURCE.searchUrl + '?search_text=' + encodeURIComponent(reference) : SOURCE.datasetUrl },
    recordType: 'government-transfer-payment-award',
    role: 'funding-and-implementation-context',
    evidenceTier: 'discovery-lead',
    evidenceStatus: 'potential',
    recipient,
    administeringOrganization: organization,
    title,
    program,
    purpose,
    description,
    location,
    amount: amount === null ? null : { value: amount, currency },
    agreementType,
    period: { start: startDate, end: endDate },
    searchableText: clean(text),
    claims: {
      establishesFundingAward: Boolean(reference || amount !== null || title),
      establishesImplementation: Boolean(recipient || title || description),
      establishesOutcomeEffect: false,
      establishesCostEffectiveness: false,
      eligibleForRecommendationEvidence: false
    },
    limitations: [
      'Award value is the stated agreement value, not necessarily actual expenditure.',
      'A funding award does not establish completion, service volume, outcomes, or causal impact.',
      'Award amount is not a unit cost or cost-effectiveness estimate.',
      'Absence of a record does not establish absence of funding or activity.'
    ]
  };
}

function buildEvaluationFollowUpQueries(record, { maxQueries = 3 } = {}) {
  if (!Number.isInteger(maxQueries) || maxQueries < 1 || maxQueries > 5) {
    throw new Error('grant-follow-up-budget-invalid');
  }
  const normalized = normalizeGrantRecord(record);
  const candidates = [
    normalized.title && normalized.recipient ? normalized.title + ' ' + normalized.recipient + ' evaluation outcomes' : null,
    normalized.program && normalized.location ? normalized.program + ' ' + normalized.location + ' impact evaluation' : null,
    normalized.purpose ? normalized.purpose + ' measured outcomes cost evaluation' : null
  ].filter(Boolean);
  return [...new Set(candidates.map(clean))].slice(0, maxQueries).map(query => ({
    query,
    purpose: 'find-independent-evaluation-or-measured-outcome-evidence',
    sourceTier: 'discovery-lead',
    doesNotPromoteFundingRecord: true
  }));
}

function summarizeFundingRecords(records = []) {
  const normalized = records.map(normalizeGrantRecord);
  const withAmounts = normalized.filter(item => item.amount);
  return {
    records: normalized,
    diagnostics: {
      totalRecords: normalized.length,
      recordsWithAmounts: withAmounts.length,
      distinctRecipients: new Set(normalized.map(item => item.recipient).filter(Boolean).map(value => value.toLowerCase())).size,
      distinctPrograms: new Set(normalized.map(item => item.program).filter(Boolean).map(value => value.toLowerCase())).size,
      fundingAmountsAreNotOutcomes: true,
      verifiedClaims: 0
    }
  };
}

module.exports = {
  SOURCE, parseCadAmount, buildGrantSearchUrl, normalizeGrantRecord,
  buildEvaluationFollowUpQueries, summarizeFundingRecords
};
