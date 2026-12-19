'use strict';

const crypto = require('node:crypto');

function stableId(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 20);
}
function normalizedSupplierKey(supplier) {
  const id = String(supplier?.id || '').trim();
  const name = String(supplier?.name || '').trim().toLowerCase().replace(/\\s+/g, ' ');
  return id ? 'id:' + id : name ? 'name:' + name : null;
}

/**
 * Convert awarded procurement records into cost observations.
 * These are historical procurement-context observations, never outcome or causal evidence.
 */
function buildAusTenderCostEvidence(acquisition) {
  if (acquisition?.schemaVersion !== 'vidik.austender-procurement-acquisition.v1') throw new Error('austender-acquisition-schema-unsupported');
  if (acquisition.procurementContextOnly !== true || acquisition.outcomeEvidence !== false) throw new Error('austender-procurement-boundary-invalid');
  if (!Array.isArray(acquisition.records)) throw new Error('austender-procurement-records-invalid');

  const seen = new Set();
  const observations = [];
  const excluded = [];
  for (const [index, record] of acquisition.records.entries()) {
    if (!record || record.sourceId !== acquisition.source?.sourceId || record.evidenceRole !== 'procurement-context' || record.outcomeEvidence !== false) {
      excluded.push({ index, reason: 'procurement-provenance-or-role-invalid' });
      continue;
    }
    const rawAmount = record.valueAmount;
    const hasAmount = rawAmount !== null && rawAmount !== undefined && rawAmount !== '';
    const amount = hasAmount ? Number(rawAmount) : null;
    if (hasAmount && (!Number.isFinite(amount) || amount < 0)) {
      excluded.push({ index, reason: 'contract-value-invalid' });
      continue;
    }
    const currency = String(record.currency || '').trim().toUpperCase();
    const validCurrency = /^[A-Z]{3}$/.test(currency) ? currency : null;
    const identity = record.releaseId && (record.contractId || record.awardId)
      ? [record.sourceId, record.releaseId, record.contractId || record.awardId].join('|')
      : stableId(JSON.stringify(record));
    const observationId = 'austender-cost:' + stableId(identity);
    if (seen.has(observationId)) {
      excluded.push({ index, reason: 'duplicate-procurement-record' });
      continue;
    }
    seen.add(observationId);
    const suppliers = Array.isArray(record.suppliers) ? record.suppliers.map(s => ({
      id: s?.id || null,
      name: s?.name || null,
      key: normalizedSupplierKey(s)
    })).filter(s => s.key) : [];
    const amountStatus = amount === null ? 'NOT_REPORTED' : amount === 0 ? 'ZERO_REPORTED' : 'OBSERVED';
    observations.push({
      id: observationId,
      sourceId: record.sourceId,
      releaseId: record.releaseId || null,
      contractId: record.contractId || null,
      awardId: record.awardId || null,
      buyer: record.buyer || null,
      suppliers,
      contractValue: { amount, currency: validCurrency, amountStatus, currencyStatus: validCurrency ? 'REPORTED' : 'NOT_REPORTED' },
      dates: { publishedAt: record.publishedAt || null, awardDate: record.awardDate || null, start: record.contractStartDate || null, end: record.contractEndDate || null },
      observationType: 'awarded-contract-value',
      evidenceRole: 'procurement-context',
      outcomeEvidence: false,
      causalEffectImported: false,
      comparability: {
        currencyComparable: Boolean(validCurrency),
        supplierValueAttribution: suppliers.length === 1 ? 'single-supplier-record' : suppliers.length > 1 ? 'shared-value-not-attributed' : 'supplier-not-identified',
        unitPrice: false,
        costEffectiveness: false,
        interventionEffectiveness: false
      },
      provenance: {
        acquisitionSchema: acquisition.schemaVersion,
        contentHash: acquisition.retrieval?.contentHash || null,
        requestedUrl: acquisition.retrieval?.requestedUrl || null,
        finalUrl: acquisition.retrieval?.finalUrl || null,
        retrievedAt: acquisition.retrieval?.retrievedAt || null,
        license: record.license || acquisition.source?.license || null,
        attribution: record.attribution || acquisition.source?.attribution || null
      }
    });
  }

  const currencyTotals = {};
  const supplierTotals = {};
  for (const item of observations) {
    const { amount, currency, amountStatus } = item.contractValue;
    if (amount === null || !currency) continue;
    if (!currencyTotals[currency]) currencyTotals[currency] = { currency, totalAwardedValue: 0, contractCount: 0, zeroValueCount: 0, basis: 'reported-awarded-contract-values-only' };
    currencyTotals[currency].totalAwardedValue += amount;
    currencyTotals[currency].contractCount += 1;
    if (amountStatus === 'ZERO_REPORTED') currencyTotals[currency].zeroValueCount += 1;

    // Never allocate a joint/multi-supplier award's full value to each supplier.
    if (item.suppliers.length !== 1) continue;
    const supplier = item.suppliers[0];
    const key = supplier.key + '|' + currency;
    if (!supplierTotals[key]) supplierTotals[key] = {
      supplierId: supplier.id,
      supplierName: supplier.name,
      currency,
      totalAwardedValue: 0,
      contractCount: 0,
      basis: 'single-supplier-awarded-contract-values-only',
      comparabilityLimitations: ['not a unit price', 'not adjusted for contract scope or duration', 'not evidence of quality, outcomes, or value for money']
    };
    supplierTotals[key].totalAwardedValue += amount;
    supplierTotals[key].contractCount += 1;
  }

  return {
    schemaVersion: 'vidik.austender-cost-evidence.v1',
    sourceId: acquisition.source.sourceId,
    jurisdiction: acquisition.source.jurisdiction || 'AU',
    observationCount: observations.length,
    observations,
    currencyTotals: Object.values(currencyTotals),
    supplierTotals: Object.values(supplierTotals),
    excluded,
    boundaries: {
      procurementContextOnly: true,
      outcomeEvidence: false,
      causalEvidence: false,
      interventionEffectiveness: false,
      currencyConversionPerformed: false,
      multiSupplierValuesAllocated: false,
      missingValuesTreatedAsZero: false
    }
  };
}

module.exports = { buildAusTenderCostEvidence };
