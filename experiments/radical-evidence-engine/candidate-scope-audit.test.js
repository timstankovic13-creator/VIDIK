'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { auditCandidate } = require('./candidate-scope-audit');

test('flags industrial water records for municipal drinking-water decisions', () => {
  const result = auditCandidate({name:'Intake water treatment in mineral extraction industries'}, {
    problem:'improve municipal drinking water quality', geography:'Ontario, Canada'
  });
  assert.ok(result.flags.includes('possible-sector-mismatch'));
  assert.equal(result.reviewPriority, 'high');
});

test('flags out-of-jurisdiction programme records', () => {
  const result = auditCandidate({name:'School program combats food insecurity in Haiti'}, {
    problem:'reduce household food insecurity', geography:'Ontario, Canada'
  });
  assert.ok(result.flags.includes('possible-geography-mismatch'));
});

test('distinguishes indicators from intervention leads without suppressing them', () => {
  const result = auditCandidate({name:'Youth unemployment percentage by province'}, {
    problem:'improve youth employment', geography:'Ontario, Canada'
  });
  assert.ok(result.flags.includes('possible-measurement-not-intervention'));
  assert.equal(result.evidenceClass, 'program-or-catalogue-lead');
});
