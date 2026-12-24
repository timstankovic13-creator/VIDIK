'use strict';

const {
  discoverSourceDrivenInterventions,
  isActionableInterventionTitle,
  interventionMatchesProblem,
  expectedInterventionFamilies
} = require('../js/source-driven-intervention-discovery');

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
  const strongCount = results.filter(r => r.grade === 'STRONG').length;
  console.log(JSON.stringify({
    diagnostic:'three-open-gap-live-discovery',certification:false,casesRun:results.length,
    strongCount,nonStrongCases:results.filter(r=>r.grade!=='STRONG').map(r=>({id:r.id,grade:r.grade,missingFamilies:r.missingFamilies || [],error:r.error || null})),
    results
  },null,2));
  if (strongCount !== CASES.length) process.exitCode = 1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
