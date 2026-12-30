'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyCatalogueRecord, summarizeCandidateRecordTypes } = require('./candidate-quality');

test('classifies statistical tables and indicators separately from interventions', () => {
  assert.equal(classifyCatalogueRecord({ name: 'Youth not in employment by province and sex' }), 'statistical-indicator');
});

test('classifies evaluations and administrative records without promoting them to interventions', () => {
  assert.equal(classifyCatalogueRecord({ name: 'Impacts of an Overdose Prevention Service on Reducing Harm' }), 'evaluation-or-outcome');
  assert.equal(classifyCatalogueRecord({ name: 'Family Violence Prevention Investment: Currently funded projects' }), 'funding-or-administration');
});

test('classifies programme and service records while preserving unclassified records', () => {
  assert.equal(classifyCatalogueRecord({ name: 'Ontario Youth Apprenticeship Program' }), 'program-or-service');
  assert.equal(classifyCatalogueRecord({ name: 'job placement', discoveryText: 'Client data includes wages and employment outcomes.' }), 'program-or-service');
  assert.equal(classifyCatalogueRecord({ name: 'wage subsidy', discoveryText: 'Client data includes wages and employment outcomes.' }), 'program-or-service');
  assert.equal(classifyCatalogueRecord({ name: 'Open data record' }), 'unclassified');
});

test('reports transparent record-type counts without filtering candidates', () => {
  const candidates = [{ name: 'Wage subsidy' }, { name: 'Employment rate by province' }, { name: 'Open data record' }];
  assert.deepEqual(summarizeCandidateRecordTypes(candidates), {
    'program-or-service': 1, 'statistical-indicator': 1, unclassified: 1
  });
  assert.equal(candidates.length, 3);
});
