const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const workflowDir = path.join(process.cwd(), '.github', 'workflows');
const canonicalPrWorkflows = new Set([
  'intelligence-completion-v1.yml',
  'pr-ci-orchestrator.yml'
]);

test('PR CI trigger architecture allows only canonical gates and orchestrator; expensive batteries remain manual-only', () => {
  const files = fs.readdirSync(workflowDir).filter((name) => name.endsWith('.yml'));
  const offenders = [];

  for (const file of files) {
    const text = fs.readFileSync(path.join(workflowDir, file), 'utf8');
    const hasPullRequestTrigger = /(^|\n)\s*pull_request\s*:/m.test(text) || /on:\s*\[[^\]]*pull_request\b/.test(text);
    if (hasPullRequestTrigger && !canonicalPrWorkflows.has(file)) {
      offenders.push(file);
    }
  }

  assert.deepEqual(offenders, [], `duplicate PR-triggered workflows remain: ${offenders.join(', ')}`);
});


test('Insight Quality fast contracts gate PR checks while live 100-problem capture remains an explicit benchmark lane', () => {
  const workflow = fs.readFileSync(path.join(workflowDir, 'intelligence-completion-v1.yml'), 'utf8');
  const manualWorkflow = fs.readFileSync(path.join(workflowDir, 'insight-quality-100-problem-manual.yml'), 'utf8');
  assert.equal(manualWorkflow.includes('  pull_request:'), false, 'the expensive 100-problem benchmark must remain manual-only');
  const stepNames = [...workflow.matchAll(/^\s*- name: (.+)$/gm)].map(match => match[1].trim());
  const position = name => stepNames.indexOf(name);
  const fast = position('Insight Quality fast preflight');
  const universe = position('Intervention universe hardening');
  const relevance = position('Intervention relevance scenario battery');
  const contracts = position('Insight Quality fast capture/replay contracts');
  const evidence = position('Evidence sufficiency hardening');
  assert.ok(fast >= 0 && universe >= 0 && relevance >= 0 && contracts >= 0 && evidence >= 0);
  assert.ok(fast < universe && universe < relevance && relevance < contracts && contracts < evidence);
  assert.equal(workflow.includes('VIDIK_DISCOVERY_CAPTURE_PATH='), false, 'the PR gate must not run the live benchmark capture');
  assert.match(manualWorkflow, /workflow_dispatch:/);
  const captureStep = manualWorkflow.split('      - name: Live 100-problem capture\n')[1]?.split('\n      - name: ')[0] || '';
  assert.ok(captureStep.includes('VIDIK_DISCOVERY_CAPTURE_PATH=/tmp/vidik-discovery-capture.json'), 'the benchmark capture step must write its fixture');
  assert.ok(captureStep.includes('node --test tests/insight-quality-battery.test.js'), 'the benchmark capture step must execute the 100-problem battery');
  assert.match(manualWorkflow, /actions\/upload-artifact@v4/);
  assert.match(manualWorkflow, /if:\s*always\(\)/);
  assert.match(manualWorkflow, /\/tmp\/vidik-discovery-capture\.json/);
  assert.match(manualWorkflow, /retention-days:\s*7/);
  assert.match(manualWorkflow, /capture:\n[\s\S]*?replay:\n\s+needs: capture/);
  assert.match(manualWorkflow, /VIDIK_DISCOVERY_CAPTURE_JOURNAL_PATH=/);
  assert.ok(manualWorkflow.includes('finalize-discovery-capture-journal.js'));
});

test('experimental PR branches use pull_request gates without duplicate push-triggered certification', () => {
  const workflow = fs.readFileSync(path.join(workflowDir, 'intelligence-completion-v1.yml'), 'utf8');
  const push = workflow.match(/^  push:\\s*\\n    branches: \\[([^\\]]+)\\]/m);
  const pullRequest = workflow.match(/^  pull_request:\\s*\\n    branches: \\[([^\\]]+)\\]/m);
  assert.ok(push && pullRequest, 'canonical workflow must declare explicit push and pull_request branches');
  const pushBranches = push[1].split(',').map(value => value.trim());
  const prBranches = pullRequest[1].split(',').map(value => value.trim());
  assert.deepEqual(pushBranches, ['main', 'intelligence-completion-v1'],
    'experimental branches must not run duplicate push and pull_request certification');
  assert.ok(prBranches.includes('experiment/semantic-vocabulary-discovery-2026-12-24'),
    'the planner PR base branch must retain its pull_request gate');
  assert.ok(prBranches.includes('experiment/radical-evidence-engine-2026-12-24'));
});

test('routine PR certification contains no broad arbitrary-problem batteries or fixed historical run references', () => {
  const workflow = fs.readFileSync(path.join(workflowDir, 'intelligence-completion-v1.yml'), 'utf8');
  const manual = fs.readFileSync(path.join(workflowDir, 'open-world-batteries-manual.yml'), 'utf8');
  const packageJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  for (const file of [
    'tests/open-world-problem-battery.test.js',
    'tests/arbitrary-problem-discovery-battery.test.js',
    'tests/unseen-problem-discovery-certification.test.js'
  ]) {
    assert.equal(workflow.includes(file), false, file + ' must not run in routine PR certification');
    assert.ok(manual.includes(file), file + ' must remain available in the explicit manual lane');
  }
  assert.equal(workflow.includes('/actions/runs/'), false);
  assert.equal(manual.includes('/actions/runs/'), false);
  assert.equal(packageJson.scripts['test:insight-quality-battery'].includes('open-world-discovery-expansion'), false);
});
