'use strict';

const { fetchGrantRecords } = require('./search');

async function main() {
  const result = await fetchGrantRecords({
    query: 'violence prevention',
    limit: 5,
    fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(20000) })
  });
  const summary = {
    status: 'queryable',
    source: result.source,
    requestedLimit: result.requestedLimit,
    returned: result.returned,
    recordTypes: [...new Set(result.records.map(record => record.recordType))],
    allRecordsRemainDiscoveryLeads: result.evidenceBoundary.allRecordsRemainDiscoveryLeads,
    verifiedClaims: result.evidenceBoundary.verifiedClaims,
    recommendationsEligible: result.evidenceBoundary.recommendationsEligible
  };
  console.log('GRANTS_DATASTORE_LIVE_PROBE ' + JSON.stringify(summary));
  if (!summary.allRecordsRemainDiscoveryLeads || summary.verifiedClaims !== 0 || summary.recommendationsEligible) {
    throw new Error('grant-datastore-evidence-boundary-violation');
  }
}

main().catch(error => {
  console.error('GRANTS_DATASTORE_LIVE_PROBE_FAILED ' + String(error?.message || error).slice(0, 240));
  process.exitCode = 1;
});
