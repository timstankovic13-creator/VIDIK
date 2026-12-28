'use strict';
module.exports = function planInterventionFirst({ problem, geography }) {
  if (!problem || !geography) throw new Error('problem-and-geography-required');
  const core = String(problem).trim()
    .replace(/^(how\s+(should|can|could|do)\s+we\s+|how\s+to\s+|reduce\s+|improve\s+|increase\s+|decrease\s+|prevent\s+|address\s+|mitigate\s+)/i, '')
    .replace(/\s+/g, ' ').trim();
  // Compact query phrases are deliberate: CKAN search often behaves like AND,
  // so appending city, country and long source labels destroys recall.
  return [
    ['program-directory', core + ' program'],
    ['budget-line', core + ' budget'],
    ['grant-award', core + ' grant'],
    ['procurement-contract', core + ' contract'],
    ['implementation-report', core + ' implementation'],
    ['service-provider', core + ' service']
  ].map(([sourceType, query], i) => ({
    id: 'IF-' + (i + 1), sourceType, query,
    geography, priority: i < 4 ? 'high' : 'normal'
  }));
};
