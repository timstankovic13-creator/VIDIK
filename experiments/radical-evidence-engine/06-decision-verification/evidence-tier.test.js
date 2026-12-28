'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const extractAtoms = require('../04-evidence-atoms/extract');
const verifyClaims = require('./verify');

test('catalogue discovery leads remain potential leads even when descriptive text contains outcome-like fields', () => {
  const atoms = extractAtoms({
    sourceId: 'catalogue-a',
    passages: [{
      text: 'Municipal drinking water treatment program',
      intervention: 'Water treatment',
      evidenceTier: 'discovery-lead',
      outcome: 'water quality improved',
      effectEstimate: '20%',
      studyDesign: 'quasi-experimental',
      url: 'https://example.org/catalogue-record'
    }]
  });
  const [result] = verifyClaims({
    claims: [{ text: 'The program reduces contamination', supportingEvidence: [atoms[0].id] }],
    evidenceAtoms: atoms
  });
  assert.equal(atoms[0].evidenceTier, 'discovery-lead');
  assert.equal(result.status, 'needs-independent-verification');
  assert.equal(result.evidenceStatus, 'potential');
});

test('discovery leads cannot become verified claims even with complete-looking metadata and two sources', () => {
  const fields = {
    evidenceTier: 'discovery-lead',
    passage: 'Catalogue record text.',
    outcome: 'repeat offending',
    outcomeMeasure: 'administrative records',
    effectEstimate: '12%',
    studyDesign: 'controlled evaluation',
    population: 'adults released from custody',
    setting: 'Ontario',
    costEstimate: '$1 million'
  };
  const atoms = [
    { id: 'lead-a', sourceId: 'catalogue-a', ...fields, provenance: { url: 'https://example.org/a' } },
    { id: 'lead-b', sourceId: 'catalogue-b', ...fields, provenance: { url: 'https://example.org/b' } }
  ];
  const [result] = verifyClaims({
    claims: [{
      text: 'The program reduces repeat offending',
      supportingEvidence: ['lead-a', 'lead-b'],
      independentVerification: true,
      checked: ['effect magnitude', 'population fit', 'implementation conditions', 'cost', 'counter-evidence', 'study design', 'outcome measurement', 'independent corroboration'],
      contradictingEvidence: ['reviewed']
    }],
    evidenceAtoms: atoms
  });
  assert.equal(result.status, 'needs-independent-verification');
  assert.equal(result.evidenceStatus, 'potential');
});

test('does not assemble a measured effect by mixing incomplete fields across separate passages', () => {
  const atoms = [
    { id: 'a1', sourceId: 'study-a', evidenceTier: 'source-passage', passage: 'Outcome and design reported.', outcome: 'injury rate', studyDesign: 'controlled study', provenance: { url: 'https://example.org/a' } },
    { id: 'b1', sourceId: 'study-b', evidenceTier: 'source-passage', passage: 'Effect estimate reported.', effectEstimate: '10%', provenance: { url: 'https://example.org/b' } }
  ];
  const [result] = verifyClaims({
    claims: [{ text: 'Intervention reduced injuries', supportingEvidence: ['a1', 'b1'] }],
    evidenceAtoms: atoms
  });
  assert.equal(result.evidenceStatus, 'potential');
});

test('measured source passages can be supported but are not verified without independent corroboration', () => {
  const atoms = extractAtoms({
    sourceId: 'study-a',
    passages: [{
      text: 'A controlled evaluation measured a reduction in the target outcome.',
      evidenceTier: 'source-passage',
      outcome: 'repeat offending',
      outcomeMeasure: 'administrative records',
      effectEstimate: '12%',
      studyDesign: 'controlled evaluation',
      population: 'adults released from custody',
      setting: 'Ontario',
      url: 'https://example.org/evaluation'
    }]
  });
  assert.equal(atoms[0].evidenceTier, 'source-passage');
  const [result] = verifyClaims({
    claims: [{ text: 'Intervention reduced repeat offending', supportingEvidence: [atoms[0].id] }],
    evidenceAtoms: atoms
  });
  assert.equal(result.evidenceStatus, 'supported');
  assert.equal(result.status, 'needs-independent-verification');
  assert.equal(result.independentSourceCount, 1);
});
