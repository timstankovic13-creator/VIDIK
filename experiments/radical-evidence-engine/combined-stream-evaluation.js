'use strict';

function keyOf(candidate) {
  return String(candidate?.canonicalName || candidate?.name || candidate?.id || '')
    .normalize('NFKC').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function compareCombinedStreams(arms = []) {
  const baseline = arms.find(arm => arm.id === 'baseline');
  if (!baseline) throw new Error('combined-stream-baseline-required');
  const baselineKeys = new Set(baseline.candidates.map(keyOf).filter(Boolean));
  const union = new Map();
  for (const arm of arms) {
    for (const candidate of arm.candidates || []) {
      const key = keyOf(candidate);
      if (!key) continue;
      const existing = union.get(key) || { ...candidate, streams: [] };
      if (!existing.streams.includes(arm.id)) existing.streams.push(arm.id);
      union.set(key, existing);
    }
  }
  const combinedCandidates = [...union.values()];
  const families = [...new Set(combinedCandidates.flatMap(candidate => candidate.family || []))].sort();
  const baselineFamilies = [...new Set(baseline.candidates.flatMap(candidate => candidate.family || []))].sort();
  const expectedFamilies = [...new Set(arms.flatMap(arm => arm.expectedFamilies || []))].sort();
  const novel = combinedCandidates.filter(candidate => !baselineKeys.has(keyOf(candidate)));
  const failures = arms.reduce((sum, arm) => sum + Number(arm.failedRequests || 0), 0);
  const requests = arms.reduce((sum, arm) => sum + Number(arm.requestCount || 0), 0);
  return {
    baseline: {
      uniqueCandidates: baselineKeys.size,
      families: baselineFamilies,
      familyCount: baselineFamilies.length
    },
    combined: {
      uniqueCandidates: combinedCandidates.length,
      incrementalUniqueCandidates: novel.length,
      families,
      familyCount: families.length,
      expectedFamilies,
      missingFamilies: expectedFamilies.filter(family => !families.includes(family)),
      familyCoverageRatio: expectedFamilies.length ? families.filter(family => expectedFamilies.includes(family)).length / expectedFamilies.length : null,
      duplicateCandidateCount: arms.reduce((sum, arm) => sum + (arm.candidates || []).length, 0) - combinedCandidates.length,
      failedRequests: failures,
      requests,
      candidates: combinedCandidates.map(candidate => ({
        id: candidate.id, name: candidate.name, canonicalName: candidate.canonicalName || candidate.name,
        family: candidate.family || [], streams: candidate.streams
      }))
    },
    incrementalByStream: arms.filter(arm => arm.id !== 'baseline').map(arm => {
      const keys = new Set(arm.candidates.map(keyOf).filter(Boolean));
      return {
        id: arm.id,
        uniqueCandidates: keys.size,
        novelVsBaseline: [...keys].filter(key => !baselineKeys.has(key)).length,
        overlappingBaseline: [...keys].filter(key => baselineKeys.has(key)).length,
        failedRequests: Number(arm.failedRequests || 0),
        requests: Number(arm.requestCount || 0)
      };
    }),
    interpretation: novel.length
      ? 'complementary-discovery-signal; independently verify relevance and evidence before promotion'
      : 'no-incremental-discovery-demonstrated'
  };
}

module.exports = { compareCombinedStreams, keyOf };
