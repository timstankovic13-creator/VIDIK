'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('index.html', 'utf8');
const ui = fs.readFileSync('js/decision-challenge-ui.js', 'utf8');

assert.match(html, /id="challengeAssumption"/);
assert.match(html, /id="challengeAddOption"/);
assert.match(html, /id="challengeBudget"/);
assert.match(html, /id="recordHumanChallenge"/);
assert.match(html, /js\/decision-challenge-ui\.js/);
assert.match(ui, /UNVERIFIED_USER_CHALLENGE/);
assert.match(ui, /includedInRecommendation: false/);
assert.match(ui, /persistedToDecisionArtifact: false/);
assert.match(ui, /localStorage/);
assert.match(ui, /replaceChildren\(\)/);
assert.doesNotMatch(ui, /innerHTML\s*=/);
assert.match(ui, /challengeEvidence/);
assert.match(html, /id="exportHumanChallenges"/);
assert.match(ui, /vidik\.human-challenge-export\.v1/);
assert.match(ui, /officialAuditRecord: false/);
assert.match(ui, /recommendationEligible: false/);
assert.match(ui, /URL\.createObjectURL/);
console.log('Human decision challenge UI: PASS (recording, local draft persistence, explicit non-promotion boundary, safe text rendering)');
