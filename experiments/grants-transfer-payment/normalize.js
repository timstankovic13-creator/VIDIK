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
  schemaUrl: 'https://open.canada.ca/data/recombinant-published-schema/grants.json',
  searchUrl: 'https://search.open.canada.ca/grants/',
  recordBaseUrl: 'https://search.open.canada.ca/grants/record/'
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

function parseMoney(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = clean(value);
  if (!raw) return null;
  const normalized = raw.replace(/^\$/, '').replace(/\s/g, '');
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized.replace(/,/g, ''));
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
  const reference = first(record, ['ref_number', 'reference_number']);
  const agreementNumber = first(record, ['agreement_number']);
  const departmentId = first(record, ['owner_org']);
  const title = first(record, ['agreement_title_en', 'agreement_title_fr', 'agreement_title']);
  const program = first(record, ['prog_name_en', 'prog_name_fr', 'program_name_en', 'program_name']);
  const purpose = first(record, ['prog_purpose_en', 'prog_purpose_fr', 'program_purpose_en', 'program_purpose']);
  const description = first(record, ['description_en', 'description_fr', 'description']);
  const expectedOutcome = first(record, ['expected_results_en', 'expected_results_fr']);
  const recipient = first(record, ['recipient_legal_name', 'recipient_operating_name', 'recipient_name', 'recipient']);
  const organization = first(record, ['owner_org_title', 'department_name_en', 'organization', 'department']);
  const city = first(record, ['recipient_city']);
  const province = first(record, ['recipient_province']);
  const country = first(record, ['recipient_country']);
  const amountCad = parseMoney(record.agreement_value);
  const foreignCurrency = first(record, ['foreign_currency_type']);
  const foreignAmount = parseMoney(record.foreign_currency_value);
  const startDate = first(record, ['agreement_start_date']);
  const endDate = first(record, ['agreement_end_date']);
  const agreementType = first(record, ['agreement_type']);
  const coverage = first(record, ['coverage']);
  const amendmentNumber = first(record, ['amendment_number']);
  const amendmentNumberNumeric = amendmentNumber !== null && /^\d+$/.test(amendmentNumber) ? Number(amendmentNumber) : null;
  const amendmentDate = first(record, ['amendment_date']);
  const isAmendment = amendmentNumberNumeric === null ? null : amendmentNumberNumeric > 0;
  const recordUrl = departmentId && reference
    ? SOURCE.recordBaseUrl + encodeURIComponent(departmentId) + ',' + encodeURIComponent(reference) + ',current'
    : (reference ? buildGrantSearchUrl(reference) : (agreementNumber ? buildGrantSearchUrl(agreementNumber) : SOURCE.datasetUrl));
  const text = [title, program, purpose, description, expectedOutcome].filter(Boolean).join(' ');
  return {
    id: reference || agreementNumber || null,
    referenceNumber: reference,
    agreementNumber,
    departmentId,
    source: { ...SOURCE, recordUrl },
    recordType: 'government-transfer-payment-award',
    role: 'funding-and-implementation-context',
    evidenceTier: 'discovery-lead',
    evidenceStatus: 'potential',
    recipient,
    recipientType: first(record, ['recipient_type']),
    administeringOrganization: organization,
    title,
    program,
    purpose,
    description,
    expectedOutcome: expectedOutcome ? { text: expectedOutcome, status: 'expected-not-measured' } : null,
    location: { city, province, country },
    coverage,
    amount: amountCad === null ? null : {
      value: amountCad,
      currency: 'CAD',
      basis: 'reported-total-agreement-value'
    },
    foreignCurrencyAmount: foreignAmount === null || !foreignCurrency ? null : {
      value: foreignAmount,
      currency: foreignCurrency,
      basis: 'reported-foreign-currency-agreement-value'
    },
    agreementType,
    period: { start: startDate, projectedEnd: endDate },
    amendment: {
      number: amendmentNumber,
      numberNumeric: amendmentNumberNumeric,
      date: amendmentDate,
      isAmendment,
      version: isAmendment === null ? 'unknown' : (isAmendment ? 'amendment' : 'original')
    },
    agreementIdentity: {
      key: departmentId && agreementNumber ? departmentId + ':' + agreementNumber : null,
      quality: departmentId && agreementNumber ? 'department-and-agreement-number' : 'incomplete'
    },
    aggregationPolicy: 'never-sum-agreement-versions',
    searchableText: clean(text),
    claims: {
      establishesFundingAward: Boolean(reference || agreementNumber || amountCad !== null || title),
      establishesImplementation: Boolean(recipient || title || description),
      establishesExpectedOutcomeOnly: Boolean(expectedOutcome),
      establishesMeasuredOutcome: false,
      establishesOutcomeEffect: false,
      establishesCostEffectiveness: false,
      eligibleForRecommendationEvidence: false
    },
    limitations: [
      'Agreement value is the reported total agreement value in CAD, not necessarily actual expenditure or cash disbursed.',
      'Amendment rows can repeat the total agreement value and must not be summed as separate awards.',
      'Projected agreement dates do not establish completion or service delivery.',
      'Expected results are intended outcomes, not measured outcomes.',
      'A funding award does not establish a change in outcomes or causal impact.',
      'Award amount is not a unit cost or cost-effectiveness estimate.',
      'Absence of a record does not establish absence of funding or activity.'
    ]
  };
}

function groupAgreementVersions(records = []) {
  const groups = new Map();
  for (const raw of records) {
    const item = raw?.recordType === 'government-transfer-payment-award' ? raw : normalizeGrantRecord(raw);
    const key = item.agreementNumber
      ? (item.departmentId ? item.departmentId + ':' + item.agreementNumber : 'unknown-owner:' + item.agreementNumber)
      : 'record:' + (item.id || String(groups.size));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()].map(([key, versions]) => {
    if (versions.length === 1) {
      return { key, versions, currentRecord: versions[0], status: 'single-record', amountAggregation: 'not-performed' };
    }
    const ownerKnown = versions.every(item => item.departmentId);
    const amendmentNumbers = versions.map(item => item.amendment.numberNumeric);
    const allVersionNumbersKnown = amendmentNumbers.every(value => value !== null);
    const uniqueNumbers = new Set(amendmentNumbers).size === amendmentNumbers.length;
    if (ownerKnown && allVersionNumbersKnown && uniqueNumbers) {
      const max = Math.max(...amendmentNumbers);
      const currentRecord = versions.find(item => item.amendment.numberNumeric === max);
      return { key, versions, currentRecord, status: 'highest-amendment-number-selected', amountAggregation: 'not-performed' };
    }
    return { key, versions, currentRecord: null, status: 'ambiguous-versions', amountAggregation: 'not-performed' };
  });
}

function buildEvaluationFollowUpQueries(record, { maxQueries = 3 } = {}) {
  if (!Number.isInteger(maxQueries) || maxQueries < 1 || maxQueries > 5) {
    throw new Error('grant-follow-up-budget-invalid');
  }
  const normalized = normalizeGrantRecord(record);
  const candidates = [
    normalized.title && normalized.recipient ? normalized.title + ' ' + normalized.recipient + ' evaluation outcomes' : null,
    normalized.program && normalized.location.province ? normalized.program + ' ' + normalized.location.province + ' impact evaluation' : null,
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
  const groups = groupAgreementVersions(normalized);
  return {
    records: normalized,
    agreementGroups: groups,
    diagnostics: {
      totalRecords: normalized.length,
      distinctAgreements: groups.length,
      recordsWithAmounts: normalized.filter(item => item.amount).length,
      amendmentRecords: normalized.filter(item => item.amendment.isAmendment === true).length,
      ambiguousVersionGroups: groups.filter(group => group.status === 'ambiguous-versions').length,
      distinctRecipients: new Set(normalized.map(item => item.recipient).filter(Boolean).map(value => value.toLowerCase())).size,
      distinctPrograms: new Set(normalized.map(item => item.program).filter(Boolean).map(value => value.toLowerCase())).size,
      fundingAmountsAreNotOutcomes: true,
      amountAggregation: 'not-performed',
      verifiedClaims: 0
    }
  };
}

module.exports = {
  SOURCE, parseMoney, buildGrantSearchUrl, normalizeGrantRecord,
  groupAgreementVersions, buildEvaluationFollowUpQueries, summarizeFundingRecords
};
