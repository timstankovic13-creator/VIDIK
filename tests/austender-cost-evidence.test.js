'use strict';

const assert = require('node:assert/strict');
const { buildAusTenderCostEvidence } = require('../js/austender-cost-evidence');

const acquisition = {
  schemaVersion: 'vidik.austender-procurement-acquisition.v1',
  source: { sourceId: 'au-austender-ocds', jurisdiction: 'AU', license: 'CC BY 3.0 AU', attribution: 'Department of Finance' },
  retrieval: { contentHash: 'sha256:fixture', requestedUrl: 'https://api.tenders.gov.au/ocds/test', finalUrl: 'https://api.tenders.gov.au/ocds/test', retrievedAt: '2026-12-18T00:00:00Z' },
  procurementContextOnly: true,
  outcomeEvidence: false,
  records: [
    { sourceId: 'au-austender-ocds', releaseId: 'r1', contractId: 'c1', awardId: 'a1', buyer: 'Agency A', suppliers: [{ id: 's1', name: 'Supplier One' }], valueAmount: 100, currency: 'AUD', contractStartDate: '2026-01-01', contractEndDate: '2026-12-31', evidenceRole: 'procurement-context', outcomeEvidence: false, license: 'CC BY 3.0 AU' },
    { sourceId: 'au-austender-ocds', releaseId: 'r2', contractId: 'c2', awardId: 'a2', buyer: 'Agency B', suppliers: [{ id: 's1', name: 'Supplier One' }], valueAmount: 50, currency: 'AUD', evidenceRole: 'procurement-context', outcomeEvidence: false },
    { sourceId: 'au-austender-ocds', releaseId: 'r3', contractId: 'c3', awardId: 'a3', buyer: 'Agency C', suppliers: [{ id: 's2', name: 'Supplier Two' }, { id: 's3', name: 'Supplier Three' }], valueAmount: 200, currency: 'AUD', evidenceRole: 'procurement-context', outcomeEvidence: false },
    { sourceId: 'au-austender-ocds', releaseId: 'r4', contractId: 'c4', awardId: 'a4', buyer: 'Agency D', suppliers: [{ id: 's4', name: 'Supplier Four' }], valueAmount: 75, currency: 'CAD', evidenceRole: 'procurement-context', outcomeEvidence: false },
    { sourceId: 'au-austender-ocds', releaseId: 'r5', contractId: 'c5', awardId: 'a5', buyer: 'Agency E', suppliers: [{ id: 's5', name: 'Supplier Five' }], valueAmount: null, currency: 'AUD', evidenceRole: 'procurement-context', outcomeEvidence: false },
    { sourceId: 'au-austender-ocds', releaseId: 'r6', contractId: 'c6', awardId: 'a6', buyer: 'Agency F', suppliers: [{ id: 's6', name: 'Supplier Six' }], valueAmount: 0, currency: 'AUD', evidenceRole: 'procurement-context', outcomeEvidence: false }
  ]
};

const result = buildAusTenderCostEvidence(acquisition);
assert.equal(result.schemaVersion, 'vidik.austender-cost-evidence.v1');
assert.equal(result.observationCount, 6);
assert.equal(result.currencyTotals.find(x => x.currency === 'AUD').totalAwardedValue, 350);
assert.equal(result.currencyTotals.find(x => x.currency === 'CAD').totalAwardedValue, 75);
assert.equal(result.supplierTotals.find(x => x.supplierId === 's1').totalAwardedValue, 150);
assert.equal(result.supplierTotals.find(x => x.supplierId === 's1').contractCount, 2);
assert.equal(result.supplierTotals.some(x => x.supplierId === 's2' || x.supplierId === 's3'), false, 'joint award value must not be duplicated across suppliers');
assert.equal(result.observations.find(x => x.contractId === 'c5').contractValue.amountStatus, 'NOT_REPORTED');
assert.equal(result.observations.find(x => x.contractId === 'c6').contractValue.amountStatus, 'ZERO_REPORTED');
assert.equal(result.boundaries.currencyConversionPerformed, false);
assert.equal(result.boundaries.outcomeEvidence, false);
assert.equal(result.boundaries.causalEvidence, false);
assert.equal(result.observations[0].provenance.contentHash, 'sha256:fixture');
assert.equal(result.supplierTotals.find(x => x.supplierId === 's1').supplierName, 'Supplier One');
const duplicate = { ...acquisition, records: [acquisition.records[0], acquisition.records[0]] };
const deduped = buildAusTenderCostEvidence(duplicate);
assert.equal(deduped.observationCount, 1);
assert.equal(deduped.excluded[0].reason, 'duplicate-procurement-record');
const invalidAmount = { ...acquisition, records: [{ ...acquisition.records[0], valueAmount: -5 }] };
assert.equal(buildAusTenderCostEvidence(invalidAmount).observationCount, 0);
assert.throws(() => buildAusTenderCostEvidence({ ...acquisition, outcomeEvidence: true }), /boundary-invalid/);
assert.throws(() => buildAusTenderCostEvidence({ ...acquisition, schemaVersion: 'other' }), /schema-unsupported/);

console.log('PASS austender cost evidence adapter: provenance, currency isolation, supplier attribution, unknown-vs-zero and evidence boundaries');
