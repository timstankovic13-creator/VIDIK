'use strict';
const assert = require('assert');
const { acquireDecisionEvidence, buildEvidenceAcquisitionTasks, buildQuantitativeAcquisitionTasks, buildGovernedDiscoveryPlan, buildInterventionUniverseSources, buildDiscoveryQueries, CORE_REQUIRED_DOMAINS } = require('../js/evidence-acquisition-orchestrator');
const { CANDIDATE_REGISTRY } = require('../js/intervention-discovery');
const { buildDiscoveryQueryPlan } = require('../js/source-driven-intervention-discovery');
const { buildAusTenderDateSource } = require('../js/austender-ocds');

function response(body, contentType='text/html') { const bytes=Buffer.from(body); return {status:200,ok:true,headers:{get(name){return name.toLowerCase()==='content-type'?contentType:String(bytes.length);}},arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}; }

(async()=>{
  assert.strictEqual(CORE_REQUIRED_DOMAINS.length,8);
  const tasks=buildEvidenceAcquisitionTasks({problem:'reduce violent crime',geography:'Ottawa',candidates:[{id:'violence-interruption',missingEvidence:['causal','implementation','cost','equity','safety']}]});
  assert.strictEqual(tasks.length,5); assert(tasks.some(x=>x.domain==='causal-evidence')); assert(tasks.some(x=>x.domain==='cost-resource')); assert(tasks.some(x=>x.domain==='population-equity'));
  const quantitativeTasks=buildQuantitativeAcquisitionTasks({problem:'reduce violent crime',geography:'Ottawa',candidates:[{id:'violence-interruption',name:'Community violence interruption'}]});
  assert.strictEqual(quantitativeTasks.length,4);
  assert(quantitativeTasks.some(x=>x.evidenceType==='verified-causal-parameter'));
  assert(quantitativeTasks.some(x=>x.evidenceType==='marginal-resource'));
  assert(quantitativeTasks.some(x=>x.evidenceType==='transportability'));
  assert(quantitativeTasks.some(x=>x.evidenceType==='uncertainty'));

  const governedPlan=buildGovernedDiscoveryPlan({objective:'reduce harm',problem:'reduce violent crime',geography:'Ottawa'});
  assert(governedPlan.steps.some(step=>step.domain==='causal-evidence'&&step.status==='SOURCE_FOUND'));
  assert(governedPlan.steps.some(step=>step.domain==='intervention-universe'&&step.status==='SOURCE_FOUND'));
  assert(governedPlan.sourceDiscovery.ranked.some(source=>source.provider==='OpenAlex'));
  assert(governedPlan.sourceDiscovery.ranked.some(source=>source.provider==='Campbell Collaboration Crime and Justice'));

  const autoSources=buildInterventionUniverseSources({problem:'reduce violent crime',geography:'Ottawa'});
  assert(autoSources.length>=2); assert(autoSources.every(source=>source.domain==='intervention-universe')); assert(autoSources.some(source=>source.url.includes('q=reduce+violent+crime+Ottawa')));

  const municipalQueries=buildDiscoveryQueries({problem:'reduce violent crime',geography:'Ottawa',workspace:'municipal'});
  assert(municipalQueries.length>4 && municipalQueries.length<=10,
    'municipal acquisition must use the shared generated multi-lane query plan, not the old four-query special case');
  const generatedMunicipalPlan=buildDiscoveryQueryPlan('reduce violent crime','municipal',20);
  assert(generatedMunicipalPlan.length>4,
    'the shared planner must generate multiple problem-led search lanes without a hand-authored phrase pack');
  assert(municipalQueries.slice(2).every(query=>generatedMunicipalPlan.some(item=>query===`${item.query} Ottawa`)),
    'municipal acquisition must execute generated planner queries rather than hand-picking keywords');
  assert(new Set(generatedMunicipalPlan.map(item=>item.queryLayer)).size>=4,
    'the generated municipal plan must cover multiple independent search lanes');

  const businessQueries=buildDiscoveryQueries({problem:'reduce customer churn',geography:'Toronto',workspace:'business'});
  assert(businessQueries.some(query=>query.includes('process redesign')),
    'business acquisition must include workspace-specific operational intervention queries');
  const businessSources=buildInterventionUniverseSources({problem:'reduce customer churn',geography:'Toronto',workspace:'business'});
  assert(businessSources.some(source=>source.discoveryQuery.includes('process redesign')),
    'workspace context must reach the generated intervention source queries');
  const communityQueries=buildDiscoveryQueries({problem:'improve disability-inclusive recreation access',geography:'Ottawa',workspace:'community'});
  assert(communityQueries.some(query=>/adaptive recreation|accessible recreation|inclusive recreation/i.test(query)),
    'community acquisition must include accessibility-specific intervention vocabulary');
  assert(buildDiscoveryQueries({problem:'reduce emergency department overcrowding',geography:'Ottawa'}).some(query=>query.includes('emergency department overcrowding')));
  const arbitraryDomainSources=buildInterventionUniverseSources({problem:'reduce emergency department overcrowding',geography:'Ottawa'}); assert(arbitraryDomainSources.length>=1);

  const localSource={url:'https://city.example/local',provider:'Test City',jurisdiction:'Ottawa',domain:'local-baseline',tier:'official_publication',observation:{value:123,unit:'people',period:'2026-01-01',asOf:'2026-01-01',aggregation:'point-in-time',extractionMethod:'test'}};
  const causalSource={url:'https://research.example/effect',provider:'Independent Research',jurisdiction:'Canada',domain:'causal-evidence',tier:'independent_causal_research',evidence:{id:'test-effect',estimate:0.25,unit:'absolute risk difference',asOf:'2026-01-01',uncertainty:{low:0.1,high:0.4},provenance:'test causal record'}};
  const fakeFetch=async url=>{if(url.includes('api.tenders.gov.au'))return response(JSON.stringify({releases:[{id:'CN-TEST',date:'2026-09-01T12:00:00Z',buyer:{name:'Test Agency'},tender:{title:'Street lighting upgrade'},awards:[{value:{amount:125000,currency:'AUD'},suppliers:[{id:'ABN-1',name:'Test Supplier'}]}]}]}),'application/json'); if(url.includes('package_search'))return response(JSON.stringify({result:{results:[{id:'external-violence-program',title:'Community violence prevention',type:'program',tags:['violent-crime'],category:'public-safety'},{id:'external-unmatched-program',title:'Coastal flood barrier initiative',type:'program',tags:['flooding'],category:'environment'}]}}),'application/json'); return response(url.includes('effect')?'causal evidence snapshot':'local baseline snapshot');};
  const result=await acquireDecisionEvidence({objective:'reduce harm',problem:'reduce violent crime',geography:'Ottawa',localSource,causalSources:[causalSource],candidateRegistry:CANDIDATE_REGISTRY,evidenceIndex:{},procurementSources:[buildAusTenderDateSource({from:'2026-09-01T00:00:00Z',to:'2026-09-02T00:00:00Z'})],fetchImpl:fakeFetch,now:new Date('2026-09-12T00:00:00Z')});
  assert.strictEqual(result.records.length,2);
  assert.equal(result.procurementRecords.length, 1);
  assert.equal(result.procurementRecords[0].valueAmount, 125000);
  assert.equal(result.procurementRecords[0].suppliers[0].name, 'Test Supplier');
  assert.equal(result.procurementRecords[0].evidenceRole, 'procurement-context');
  assert.equal(result.procurementRecords[0].outcomeEvidence, false);
  assert.equal(result.procurementCostEvidence.length, 1);
  assert.equal(result.procurementCostEvidence[0].observationCount, 1);
  assert.equal(result.procurementCostEvidence[0].observations[0].contractValue.amount, 125000);
  assert.equal(result.procurementCostEvidence[0].observations[0].contractValue.currency, 'AUD');
  assert.equal(result.procurementCostEvidence[0].boundaries.outcomeEvidence, false);
  assert.equal(result.procurementCostEvidence[0].boundaries.causalEvidence, false);
  assert(result.interventionUniverse.some(x=>x.id==='violence-interruption'));
  assert(result.interventionUniverse.some(x=>x.id==='external-violence-program'));
  assert(result.governedInterventionSources.length>=2); assert(result.governedInterventionSources.every(source=>source.discoveryQuery));
  assert(result.discoveryDiagnostics.unmatched.some(x=>x.id==='external-unmatched-program'));
  assert(result.acquisitionTasks.some(x=>x.candidateId==='external-violence-program'));
  assert(result.quantitativeAcquisitionTasks.some(x=>x.candidateId==='external-violence-program'&&x.evidenceType==='marginal-resource'));
  assert(result.quantitativeAcquisitionTasks.every(x=>x.priority==='critical'));
  assert(result.candidateUniverseHash); assert(result.acquisitionPlanHash); assert(result.gaps.length>0); assert(result.coverage.missingDomains.includes('implementation'));
  console.log('evidence-acquisition-orchestrator tests passed');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
