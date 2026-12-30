'use strict';

const { SOURCE, normalizeGrantRecord } = require('./normalize');
const RESOURCE_ID = '1d15a62f-5656-49ad-8c88-f40ce689d831';
const FIELDS = Object.freeze([
  'ref_number','agreement_number','owner_org','amendment_number','amendment_date','recipient_legal_name','recipient_operating_name',
  'recipient_type','owner_org_title','agreement_title_en','prog_name_en','prog_purpose_en',
  'agreement_value','foreign_currency_type','foreign_currency_value','agreement_type',
  'agreement_start_date','agreement_end_date','recipient_province','recipient_city',
  'recipient_country','coverage','description_en','expected_results_en'
]);
const SEARCH_FIELDS = Object.freeze([
  'agreement_title_en','prog_name_en','prog_purpose_en','description_en',
  'expected_results_en','recipient_legal_name','recipient_operating_name','owner_org_title'
]);

function buildDataStoreSearchUrl({ query, field = 'agreement_title_en', limit = 25, offset = 0 } = {}) {
  const text = String(query || '').trim();
  if (text.length < 2) throw new Error('grant-search-query-too-short');
  if (!SEARCH_FIELDS.includes(field)) throw new Error('grant-search-field-not-allowlisted');
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('grant-search-limit-out-of-range');
  if (!Number.isInteger(offset) || offset < 0 || offset > 1000000) throw new Error('grant-search-offset-out-of-range');
  const url = new URL('https://open.canada.ca/data/en/api/3/action/datastore_search');
  url.searchParams.set('resource_id', RESOURCE_ID);
  // The portal rejects all-column full-text q searches on this >100k-row table.
  // CKAN's field-specific q form is used to keep each acquisition arm targeted.
  url.searchParams.set('q', JSON.stringify({ [field]: text }));
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('include_total', 'false');
  url.searchParams.set('fields', FIELDS.join(','));
  return url.toString();
}

async function fetchGrantRecords({ query, field = 'agreement_title_en', limit = 25, offset = 0, fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('grant-fetch-implementation-required');
  const url = buildDataStoreSearchUrl({ query, field, limit, offset });
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!response?.ok) {
    let detail = '';
    try {
      const body = typeof response.text === 'function' ? await response.text() : '';
      if (body) {
        try {
          const parsed = JSON.parse(body);
          const value = parsed.error || parsed.message || parsed.help || '';
          detail = typeof value === 'string' ? value : JSON.stringify(value);
        } catch (_) { detail = body; }
      }
    } catch (_) {}
    const safeDetail = detail.replace(/https?:\/\/\S+/g, '[url]').replace(/[^a-zA-Z0-9 _.-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new Error('grant-datastore-http:' + Number(response?.status || 0) + (safeDetail ? ':' + safeDetail : ''));
  }
  let payload;
  try { payload = await response.json(); }
  catch (_) { throw new Error('grant-datastore-invalid-json'); }
  if (payload?.success !== true || !Array.isArray(payload?.result?.records)) {
    throw new Error('grant-datastore-resource-not-queryable');
  }
  const records = payload.result.records.map(normalizeGrantRecord);
  return {
    source: SOURCE.id,
    query,
    searchField: field,
    requestedLimit: limit,
    offset,
    returned: records.length,
    records,
    evidenceBoundary: {
      allRecordsRemainDiscoveryLeads: records.every(item => item.evidenceTier === 'discovery-lead' && item.evidenceStatus === 'potential'),
      verifiedClaims: 0,
      recommendationsEligible: false
    }
  };
}

module.exports = { RESOURCE_ID, FIELDS, SEARCH_FIELDS, buildDataStoreSearchUrl, fetchGrantRecords };
