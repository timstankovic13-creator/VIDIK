'use strict';
module.exports = function planMechanisms({ problem, geography, mechanisms = [] }) {
  if (!problem || !geography) throw new Error('problem-and-geography-required');
  return [...new Set(mechanisms.map(value => String(value || '').trim()).filter(Boolean))]
    .map((mechanism, i) => ({
      id: 'MF-' + (i + 1),
      mechanism,
      // Keep the query centred on the causal mechanism. Repeating the whole
      // problem and geography makes strict catalogue search needlessly brittle.
      query: mechanism,
      requiresMechanismEvidence: true
    }));
};
