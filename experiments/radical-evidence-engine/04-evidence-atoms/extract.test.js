'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const extract=require('./extract');

test('keeps unknown estimates unknown and carries passage provenance',()=>{
  const [atom]=extract({sourceId:'S1',passages:[{text:'Program reduced injuries',outcome:'injuries',locator:'p.4'}]});
  assert.equal(atom.effectEstimate,null);
  assert.equal(atom.costEstimate,null);
  assert.equal(atom.verificationStatus,'unverified');
  assert.equal(atom.provenance.locator,'p.4');
});

test('preserves extracted study design, measured outcomes, cost and limitations without upgrading status',()=>{
  const [atom]=extract({sourceId:'study-1',passages:[{
    text:'Controlled study measured injury rates',outcome:'injuries',outcomeMeasure:'injury rate',
    measurementMethod:'police records',effectEstimate:-0.12,uncertainty:'95% CI -0.2 to -0.04',
    population:'urban residents',setting:'municipality',design:'controlled before-after',
    comparator:'matched comparison areas',sampleSize:1200,followUpPeriod:'24 months',
    costEstimate:250000,limitations:'non-random allocation',locator:'Table 2, p. 8'
  }]});
  assert.equal(atom.outcomeMeasure,'injury rate');
  assert.equal(atom.design,'controlled before-after');
  assert.equal(atom.comparator,'matched comparison areas');
  assert.equal(atom.costEstimate,250000);
  assert.equal(atom.limitations,'non-random allocation');
  assert.equal(atom.verificationStatus,'unverified');
});
