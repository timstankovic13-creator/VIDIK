'use strict';

const { test } = require('node:test');

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const optimizer = require('../js/decision-portfolio-optimizer');
const uiSource = fs.readFileSync('js/decision-portfolio-ui.js', 'utf8');

class FakeNode {
  constructor(id = '') { this.id = id; this.value = ''; this.textContent = ''; this.className = ''; this.children = []; this.listeners = {}; this.dataset = {}; }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
}
function treeHasText(node, expected) {
  return node.textContent === expected || node.children.some(child => treeHasText(child, expected));
}
function mountWorkbench({ model = '', pool = '90000' } = {}) {
  const ids = ['portfolioModelInput', 'runPortfolioAllocation', 'portfolioStatus', 'portfolioResults', 'pool', 'portfolioCurrency'];
  const elements = Object.fromEntries(ids.map(id => [id, new FakeNode(id)]));
  elements.portfolioModelInput.value = model;
  elements.pool.value = pool;
  elements.portfolioCurrency.value = 'CAD';
  const document = { getElementById: id => elements[id] || null, createElement: tag => new FakeNode(tag) };
  vm.runInNewContext(uiSource, { document, window: { VIDIKDecisionPortfolioOptimizer: optimizer } });
  return { elements, click: () => elements.runPortfolioAllocation.listeners.click() };
}
const validModel = {
  candidates: [{ id: 'prevention', name: 'Prevention', status: 'ADMISSIBLE', effectUnit: 'incidents avoided', resourceUnit: 'CAD', marginalReturns: [{ resource: 40000, effect: 10, uncertainty: { low: 8, high: 12 }, verified: true, evidenceIds: ['causal', 'capacity', 'activity'], sourceIds: ['trial-a', 'registry-b'], independenceGroups: ['research-a', 'government-b'] }] }],
  assumptions: { effectsAdditive: true, interactionEvidenceIds: ['interaction-a', 'interaction-b'], interactionIndependenceGroups: ['research-a', 'government-b'] }
};

test('portfolio workbench reports malformed JSON without producing an allocation', () => {
  const app = mountWorkbench({ model: '{not-json' });
  app.click();
  assert.match(app.elements.portfolioStatus.textContent, /not valid JSON/i);
  assert.equal(app.elements.portfolioResults.children.length, 0);
});

test('portfolio workbench renders a fail-closed result when evidence is insufficient', () => {
  const app = mountWorkbench({ model: JSON.stringify({ candidates: [], assumptions: {} }) });
  app.click();
  assert.match(app.elements.portfolioStatus.textContent, /Blocked by evidence/i);
  assert.ok(app.elements.portfolioResults.children.length > 0);
  assert.equal(app.elements.portfolioResults.children[0].textContent, 'Allocation not produced');
});

test('portfolio workbench executes the optimizer and renders point, downside and upside allocations', () => {
  const app = mountWorkbench({ model: JSON.stringify(validModel) });
  app.click();
  assert.match(app.elements.portfolioStatus.textContent, /All three scenarios agree/i);
  assert.ok(treeHasText(app.elements.portfolioResults, 'Expected / point estimate'));
  assert.ok(treeHasText(app.elements.portfolioResults, 'Downside case'));
  assert.ok(treeHasText(app.elements.portfolioResults, 'Upside case'));
  assert.ok(app.elements.portfolioResults.children.some(child => /does not independently verify supplied evidence/.test(child.textContent)));
});

test('portfolio workbench refuses to calculate without a positive resource pool', () => {
  const app = mountWorkbench({ model: JSON.stringify(validModel), pool: '0' });
  app.click();
  assert.match(app.elements.portfolioStatus.textContent, /positive resource pool/i);
  assert.equal(app.elements.portfolioResults.children.length, 0);
});

console.log('Browser portfolio workbench runtime behavior: PASS');
