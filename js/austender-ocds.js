'use strict';

const { SOURCE_REGISTRY } = require('./source-registry');
const { retrieve, parsePayload } = require('./data-acquisition');

const AUS_TENDER_SOURCE_ID = 'au-austender-ocds';
const DATE_FIELDS = Object.freeze(['contractPublished', 'contractStart', 'contractEnd', 'contractLastModified']);
const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;

function buildAusTenderDateSource({ from, to, dateField = 'contractPublished' } = {}) {
  if (!DATE_FIELDS.includes(dateField)) throw new Error('austender-date-field-unsupported');
  const fromMs = Date.parse(from), toMs = Date.parse(to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) throw new Error('austender-date-window-invalid');
  if (toMs - fromMs > MAX_WINDOW_MS) throw new Error('austender-date-window-exceeds-1-day');
  const base = SOURCE_REGISTRY.find(source => source.sourceId === AUS_TENDER_SOURCE_ID);
  if (!base) throw new Error('austender-source-not-registered');
  const fromIso = new Date(fromMs).toISOString();
  const toIso = new Date(toMs).toISOString();
  return Object.freeze({
    ...base,
    url: `https://api.tenders.gov.au/ocds/findByDates/${dateField}/${encodeURIComponent(fromIso)}/${encodeURIComponent(toIso)}`,
    queryTemplateId: `austender-${dateField}-window-v1`,
    queryWindow: { from: fromIso, to: toIso },
    evidenceRole: 'procurement-context',
    outcomeEvidence: false
  });
}

function extractAusTenderProcurementRecords(packageData, { sourceId = AUS_TENDER_SOURCE_ID } = {}) {
  const releases = Array.isArray(packageData?.releases) ? packageData.releases : [];
  return releases.map(release => {
    const awards = Array.isArray(release.awards) ? release.awards : [];
    const contracts = Array.isArray(release.contracts) ? release.contracts : [];
    const award = awards[0] || {};
    const contract = contracts[0] || {};
    // Do not ingest tender titles, tender documents, or other Approach to Market materials.
    const value = award.value || contract.value || null;
    const suppliers = awards.flatMap(item => Array.isArray(item.suppliers) ? item.suppliers : [])
      .map(item => ({ id: item.id || null, name: item.name || null }));
    return {
      sourceId,
      releaseId: release.id || null,
      publishedAt: release.date || null,
      buyer: release.buyer?.name || null,
      contractId: contract.id || award.id || null,
      valueAmount: value?.amount !== null && value?.amount !== undefined && Number.isFinite(Number(value.amount)) ? Number(value.amount) : null,
      currency: value?.currency || null,
      awardDate: award.date || null,
      contractStartDate: contract.period?.startDate || null,
      contractEndDate: contract.period?.endDate || null,
      suppliers,
      evidenceRole: 'procurement-context',
      outcomeEvidence: false,
      attribution: 'AusTender materials are released by the Department of Finance.',
      license: 'CC BY 3.0 AU; Approach to Market materials excluded'
    };
  });
}

async function acquireAusTenderProcurementWindow({
  from,
  to,
  dateField = 'contractPublished',
  fetchImpl = globalThis.fetch,
  now = new Date(),
  signal,
  requestTimeoutMs = 8000,
  providerRequestSlot
} = {}) {
  const source = buildAusTenderDateSource({ from, to, dateField });
  const retrieval = await retrieve(source, {
    fetchImpl,
    now,
    signal,
    requestTimeoutMs,
    ...(providerRequestSlot ? { providerRequestSlot } : {})
  });
  const parsed = parsePayload(retrieval.bytes, retrieval.retrieval.contentType);
  if (parsed.format !== 'json' || !parsed.value || !Array.isArray(parsed.value.releases)) {
    throw new Error('austender-response-releases-invalid');
  }
  const records = extractAusTenderProcurementRecords(parsed.value, { sourceId: source.sourceId });
  return {
    schemaVersion: 'vidik.austender-procurement-acquisition.v1',
    source: {
      sourceId: source.sourceId,
      provider: source.provider,
      jurisdiction: source.jurisdiction,
      domain: source.domain,
      license: source.license,
      attribution: source.attribution
    },
    queryWindow: source.queryWindow,
    retrieval: retrieval.retrieval,
    records,
    recordCount: records.length,
    procurementContextOnly: true,
    outcomeEvidence: false,
    tenderMaterialsExcluded: true
  };
}

module.exports = {
  AUS_TENDER_SOURCE_ID,
  DATE_FIELDS,
  buildAusTenderDateSource,
  extractAusTenderProcurementRecords,
  acquireAusTenderProcurementWindow
};
