'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('./planner');
test('uses compact implementation, budget, grant and contract queries', () => {
  const rows = plan({ problem: 'reduce pedestrian injuries', geography: 'Ottawa, Canada' });
  assert.equal(rows.length, 6);
  assert.ok(rows.some(row => row.sourceType === 'budget-line' && row.query === 'pedestrian injuries budget'));
  assert.ok(rows.some(row => row.sourceType === 'grant-award'));
  assert.ok(rows.every(row => row.geography === 'Ottawa, Canada'));
  assert.ok(rows.every(row => !row.query.includes('Ottawa')));
});
