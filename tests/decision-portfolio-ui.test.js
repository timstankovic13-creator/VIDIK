'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const optimizer = fs.readFileSync('js/decision-portfolio-optimizer.js', 'utf8');
const ui = fs.readFileSync('js/decision-portfolio-ui.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');

assert.match(optimizer, /root\.VIDIKDecisionPortfolioOptimizer/);
assert.match(optimizer, /module\.exports = api/);
assert.match(ui, /evaluatePortfolioAllocation/);
assert.match(ui, /runPortfolioAllocation/);
assert.match(ui, /JSON\.parse/);
assert.match(ui, /No allocation was generated/);
assert.match(ui, /does not independently verify supplied evidence/);
assert.match(ui, /Expected \/ point estimate/);
assert.match(ui, /Downside case/);
assert.match(ui, /Upside case/);
assert.match(html, /id="portfolioModelInput"/);
assert.match(html, /id="runPortfolioAllocation"/);
assert.match(html, /js\/decision-portfolio-optimizer\.js/);
assert.match(html, /js\/decision-portfolio-ui\.js/);
console.log('Browser portfolio workbench contract: PASS');
