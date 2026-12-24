'use strict';

const {
  discoverSourceDrivenInterventions,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');
const { SOURCE_REGISTRY } = require('../js/source-registry');

const CASES = [
  { id: 'research-opioid-overdose', workspace: 'research', jurisdiction: 'US', problem: 'study interventions for opioid overdose prevention' },
  { id: 'research-energy-poverty', workspace: 'research', jurisdiction: 'UK', problem: 'study energy poverty interventions' },
  { id: 'remote-service-delivery', workspace: 'enterprise', jurisdiction: 'CA', problem: 'improve remote service delivery' }
];

async function main() {
  const results = [];
  for (const item of CASES) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('case-diagnostic-timeout')), 4 * 60 * 1000);
    try {
      const result = await discoverSourceDrivenInterventions({
        problem: item.problem, jurisdiction: item.jurisdiction,
        workspace: item.workspace, rows: 5, signal: controller.signal
      });
      const candidates = result.candidates || [];
      const relevant = candidates.filter(candidate => interventionMatchesProblem(item.problem, candidate, item.workspace));
      const actionable = candidates.filter(candidate => isActionableInterventionTitle(candidate.name, candidate.discoveryText));
      const families = [...new Set(candidates.flatMap(candidate => candidate.interventionFamily || []))];
      const expected = result.interventionUniverse?.expectedInterventionFamilies || expectedInterventionFamilies(item.problem, item.workspace);
      results.push({
        ...item, candidateCount: candidates.length, relevantCount: relevant.length,
        actionableCount: actionable.length, relevanceRatio: candidates.length ? Number((relevant.length / candidates.length).toFixed(2)) : 0,
        interventionFamilies: families, expectedFamilies: expected,
        missingFamilies: result.interventionUniverse?.missingInterventionFamilies || expected.filter(f => !families.includes(f)),
        grade: candidates.length && actionable.length === candidates.length && relevant.length / candidates.length >= 0.5 && families.length >= 2
          ? 'STRONG' : (relevant.length ? 'USEFUL-INCOMPLETE' : 'BLOCKED'),
        candidates: candidates.slice(0, 10).map(c => ({name:c.name,source:c.discovery?.source || null,family:c.interventionFamily || []})),
        sources: (result.sourceSearches || []).map(s => ({
          sourceId:s.sourceId,status:s.status,queriesAttempted:s.queriesAttempted,
          candidatesReturned:s.candidatesReturned,failedQueryCount:s.failedQueryCount,
          failureClasses:s.failureClasses || {},missingFamilies:s.missingFamilies || []
        }))
      });
    } catch (error) {
      results.push({...item,grade:'DIAGNOSTIC-ERROR',error:error?.message || String(error)});
    } finally { clearTimeout(timeout); }
  }
  const sourceStreamSummary = new Map();
  for (const result of results) {
    for (const source of result.sources || []) {
      const summary = sourceStreamSummary.get(source.sourceId) || {
        sourceId: source.sourceId, calls: 0, statuses: {}, queriesAttempted: 0,
        candidatesReturned: 0, failedQueryCount: 0, failureClasses: {}
      };
      summary.calls += 1;
      summary.statuses[source.status || 'unknown'] = (summary.statuses[source.status || 'unknown'] || 0) + 1;
      summary.queriesAttempted += Number(source.queriesAttempted || 0);
      summary.candidatesReturned += Number(source.candidatesReturned || 0);
      summary.failedQueryCount += Number(source.failedQueryCount || 0);
      for (const [failureClass, count] of Object.entries(source.failureClasses || {})) {
        summary.failureClasses[failureClass] = (summary.failureClasses[failureClass] || 0) + Number(count || 0);
      }
      sourceStreamSummary.set(source.sourceId, summary);
    }
  }
  const strongCount = results.filter(r => r.grade === 'STRONG').length;
  console.log(JSON.stringify({
    diagnostic:'three-open-gap-live-discovery',certification:false,casesRun:results.length,
    strongCount,
    sourceStreamSummary:[...sourceStreamSummary.values()].sort((a,b)=>a.sourceId.localeCompare(b.sourceId)),
    registeredSourceInventory:{
      enabled:SOURCE_REGISTRY.filter(source=>source.enabled!==false).map(source=>source.sourceId),
      disabled:SOURCE_REGISTRY.filter(source=>source.enabled===false).map(source=>({sourceId:source.sourceId,reason:source.disabledReason||'disabled-by-policy'}))
    },
    nonStrongCases:results.filter(r=>r.grade!=='STRONG').map(r=>({id:r.id,grade:r.grade,missingFamilies:r.missingFamilies || [],error:r.error || null})),
    results
  },null,2));
  if (strongCount !== CASES.length) process.exitCode = 1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
