'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const verify=require('./verify');

test('a citation identifier alone is not verified support',()=>{
  const [claim]=verify({claims:[{text:'Program works',supportingEvidence:['S1']}]});
  assert.equal(claim.status,'needs-independent-verification');
  assert.equal(claim.evidenceStatus,'potential');
  assert.equal(claim.transferability,'unassessed');
  assert.ok(claim.missing.includes('counter-evidence'));
  assert.equal(claim.provenanceComplete,false);
});

test('catalogue descriptions remain potential leads, not outcome evidence',()=>{
  const [claim]=verify({claims:[{text:'A catalogue lists this program',supportingEvidence:['A1']}],evidenceAtoms:[{
    id:'A1',sourceId:'catalogue',passage:'Program description only',intervention:'Program',
    provenance:{locator:'https://catalogue.example/record'},verificationStatus:'unverified'
  }]});
  assert.equal(claim.status,'needs-independent-verification');
  assert.equal(claim.evidenceStatus,'potential');
  assert.ok(claim.missing.includes('effect magnitude'));
  assert.ok(claim.missing.includes('outcome measurement'));
});

test('measured outcomes can be supported but not verified without full checks',()=>{
  const evidenceAtoms=[
    {id:'E1',sourceId:'study-a',passage:'Measured outcome',outcome:'injuries',outcomeMeasure:'injury rate',effectEstimate:-0.2,population:'urban residents',setting:'city',design:'controlled study',costEstimate:100,provenance:{locator:'p.4'}},
    {id:'E2',sourceId:'study-b',passage:'Replication outcome',outcome:'injuries',outcomeMeasure:'injury rate',effectEstimate:-0.15,population:'urban residents',setting:'city',design:'controlled study',costEstimate:120,provenance:{url:'https://study.example'}}
  ];
  const [claim]=verify({claims:[{text:'Intervention reduces injuries',supportingEvidence:['E1','E2'],targetJurisdiction:'CA-ON',sourceJurisdictions:['CA-ON']}],evidenceAtoms});
  assert.equal(claim.status,'needs-independent-verification');
  assert.equal(claim.evidenceStatus,'supported');
  assert.equal(claim.independentSourceCount,2);
  assert.equal(claim.transferability,'same-jurisdiction');
  assert.ok(claim.missing.includes('counter-evidence'));
});

test('only fully checked, independently corroborated claims can be verified',()=>{
  const checked=['effect magnitude','population fit','implementation conditions','cost','counter-evidence','study design','outcome measurement','independent corroboration'];
  const evidenceAtoms=['study-a','study-b'].map((sourceId,i)=>({id:'E'+i,sourceId,passage:'Study passage',outcome:'injuries',outcomeMeasure:'injury rate',effectEstimate:-0.2,population:'residents',setting:'city',design:'controlled',cost:100,provenance:{locator:'p.'+(i+1)}}));
  const [claim]=verify({claims:[{text:'Supported claim',supportingEvidence:['E0','E1'],checked,independentVerification:true,targetJurisdiction:'CA-ON',sourceJurisdictions:['CA-ON']}],evidenceAtoms});
  assert.equal(claim.status,'verified');
  assert.equal(claim.evidenceStatus,'verified');
  assert.deepEqual(claim.missing,[]);
});
