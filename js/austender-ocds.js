'use strict';

const { SOURCE_REGISTRY } = require('./source-registry');

const AUS_TENDER_SOURCE_ID = 'au-austender-ocds';
const DATE_FIELDS = Object.freeze(['contractPublished', 'contractStart', 'contractEnd', 'contractLastModified']);
const MAX_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;

function buildAusTenderDateSource({ from, to, dateField = 'contractPublished' } = {}) {
  if (!DATE_FIELDS.includes(dateField)) throw new Error('austender-date-field-unsupported');
  const fromMs = Date.parse(from), toMs = Date.parse(to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) throw new Error('austender-date-window-invalid');
  if (toMs - fromMs > MAX_WINDOW_MS) throw new Error('austender-date-window-exceeds-31-days');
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
    const value = award.value || contract.value || release.tender?.value || null;
    const suppliers = awards.flatMap(item => Array.isArray(item.suppliers) ? item.suppliers : [])
      .map(item => ({ id: item.id || null, name: item.name || null }));
    return {
      sourceId,
      releaseId: release.id || null,
      publishedAt: release.date || null,
      buyer: release.buyer?.name || null,
      title: release.tender?.title || contract.description || award.description || null,
      valueAmount: Number.isFinite(Number(value?.amount)) ? Number(value.amount) : null,
      currency: value?.currency || null,
      awardDate: award.date || null,
      suppliers,
      evidenceRole: 'procurement-context',
      outcomeEvidence: false,
      attribution: 'AusTender materials are released by the Department of Finance.',
      license: 'CC BY 3.0 AU; Approach to Market materials excluded'
    };
  });
}

module.exports = { AUS_TENDER_SOURCE_ID, DATE_FIELDS, buildAusTenderDateSource, extractAusTenderProcurementRecords };
