'use strict';

// Preserve provider-level acquisition outcomes without guessing classifications
// that an adapter did not explicitly report.
function summarizeSourceSearchAttempts(sourceSearches = []) {
  return (Array.isArray(sourceSearches) ? sourceSearches : []).map(search => {
    const attempts = Array.isArray(search?.attempts) ? search.attempts : [];
    const statusCounts = {}, failureClasses = {}, failureStages = {}, failureStatuses = {};
    for (const attempt of attempts) {
      const status = String(attempt?.status || 'unknown');
      statusCounts[status] = (statusCounts[status] || 0) + 1;
      if (status !== 'search-failed') continue;
      const kind = attempt?.failureClass || 'unclassified';
      const stage = attempt?.failureStage || 'unspecified';
      const http = attempt?.failureStatus == null ? 'no-http-status' : String(attempt.failureStatus);
      failureClasses[kind] = (failureClasses[kind] || 0) + 1;
      failureStages[stage] = (failureStages[stage] || 0) + 1;
      failureStatuses[http] = (failureStatuses[http] || 0) + 1;
    }
    const compact = attempt => ({
      query: String(attempt?.query || '').slice(0, 180),
      queryLayer: attempt?.queryLayer || null,
      status: attempt?.status || 'unknown',
      failureClass: attempt?.failureClass || null,
      failureStage: attempt?.failureStage || null,
      failureStatus: attempt?.failureStatus ?? null,
      failureReason: String(attempt?.failureReason || '').slice(0, 180) || null,
      providerReason: String(attempt?.providerReason || '').slice(0, 180) || null,
      retryAfterMs: attempt?.retryAfterMs ?? null,
      terminal: attempt?.terminal ?? null,
      recordsConsidered: attempt?.recordsConsidered ?? null,
      candidatesReturned: attempt?.candidatesReturned ?? null
    });
    const failed = attempts.filter(attempt => attempt?.status === 'search-failed');
    const empty = attempts.filter(attempt => attempt?.status === 'searched-empty');
    return {
      sourceId: search?.sourceId || 'unknown-source',
      status: search?.status || 'unknown',
      queryBudget: search?.queryBudget ?? null,
      queriesAttempted: search?.queriesAttempted ?? attempts.length,
      failedQueryCount: search?.failedQueryCount ?? failed.length,
      usableQueryCount: search?.usableQueryCount ?? null,
      attemptStatusCounts: statusCounts,
      failureClasses,
      failureStages,
      failureStatuses,
      failedAttempts: failed.slice(0, 12).map(compact),
      emptyAttempts: empty.slice(0, 6).map(compact)
    };
  });
}
module.exports = { summarizeSourceSearchAttempts };
