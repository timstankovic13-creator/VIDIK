'use strict';

const assert = require('node:assert/strict');
const { validateMarginalResourceEvidence, marginalOutcomePerResource } = require('../js/marginal-resource-evidence');

const validMarginalRecord = {
  intervention: 'community-violence-interruption',
  evidenceRole: 'marginal-effect',
  outcomeEvidence: true,
  causalEvidence: true,
  resourceUnit: 'CAD',
  resourceAmount: 100000,
  incrementalCapacity: 10,
  incrementalActivity: 100,
  incrementalOutcome: 5,
  unit: 'serious-harms-avoided',
  evidenceId: 'causal-study-parameter-001',
  provenance: { source: 'independent-causal-study', method: 'quasi-experimental' },
  uncertainty: { low: 2, high: 8 },
  transportability: { admissible: true }
};

const valid = validateMarginalResourceEvidence(validMarginalRecord);
assert.equal(valid.valid, true);
assert.deepEqual(valid.failures, []);

const procurementRecord = {
  ...validMarginalRecord,
  evidenceId: 'austender-cost:award-001',
  evidenceRole: 'procurement-context',
  procurementContextOnly: true,
  outcomeEvidence: false,
  provenance: { source: 'au-austender-ocds', contractId: 'contract-001' }
};
const blocked = validateMarginalResourceEvidence(procurementRecord);
assert.equal(blocked.valid, false);
assert(blocked.failures.includes('procurement-context-not-marginal-effect-evidence'));
assert.equal(marginalOutcomePerResource(procurementRecord).value, null);

console.log('PASS procurement marginal firewall: awarded-contract context cannot qualify as marginal outcome evidence');

const untypedOutcome = validateMarginalResourceEvidence({
  ...validMarginalRecord,
  evidenceRole: undefined
});
assert.equal(untypedOutcome.valid, false);
assert(untypedOutcome.failures.includes('explicit-marginal-effect-role-required'));
assert.equal(marginalOutcomePerResource({ ...validMarginalRecord, evidenceRole: undefined }).value, null);

const outcomeOnly = validateMarginalResourceEvidence({
  ...validMarginalRecord,
  evidenceRole: 'outcome',
  causalEvidence: false
});
assert.equal(outcomeOnly.valid, false);
assert(outcomeOnly.failures.includes('explicit-marginal-effect-role-required'));
assert(outcomeOnly.failures.includes('evidence-explicitly-not-effect-evidence'));

const explicitlyNonCausal = validateMarginalResourceEvidence({
  ...validMarginalRecord,
  causalEvidence: false
});
assert.equal(explicitlyNonCausal.valid, false);
assert(explicitlyNonCausal.failures.includes('evidence-explicitly-not-effect-evidence'));
