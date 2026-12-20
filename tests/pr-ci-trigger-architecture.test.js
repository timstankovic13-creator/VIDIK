const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const workflowDir = path.join(process.cwd(), '.github', 'workflows');
const canonicalPrWorkflows = new Set([
  'intelligence-completion-v1.yml',
  'pr-ci-orchestrator.yml',
  'independent-generalization-60.yml'
]);

test('PR CI trigger architecture allows canonical gates plus only the scoped independent 60-case benchmark', () => {
  const files = fs.readdirSync(workflowDir).filter((name) => name.endsWith('.yml'));
  const offenders = [];

  for (const file of files) {
    const text = fs.readFileSync(path.join(workflowDir, file), 'utf8');
    const hasPullRequestTrigger = /(^|\\n)\\s*pull_request\\s*:/m.test(text) || /on:\\s*\\[[^\\]]*pull_request\\b/.test(text);
    if (hasPullRequestTrigger && !canonicalPrWorkflows.has(file)) {
      offenders.push(file);
    }
  }

  assert.deepEqual(offenders, [], `unapproved PR-triggered workflows remain: ${offenders.join(', ')}`);

  const benchmark = fs.readFileSync(path.join(workflowDir, 'independent-generalization-60.yml'), 'utf8');
  assert.match(benchmark, /pull_request:\\s*\\n\\s+branches:\\s*\\n\\s+- main/);
  assert.match(benchmark, /pull_request:[\\s\\S]*?paths:\\s*\\n(?:\\s+- [^\\n]+\\n)+/);
  assert.match(benchmark, /cancel-in-progress:\\s*false/, 'the frozen benchmark must not cancel an in-flight run');
  for (const requiredPath of [
    'js/data-acquisition.js',
    'js/source-driven-intervention-discovery.js',
    'js/source-driven-evidence-discovery.js',
    'js/source-registry.js',
    'js/source-license-policy.js',
    'tests/independent-generalization-60.test.js',
    'tests/discovery-quality-60-baseline.test.js',
    'tests/source-driven-intervention-discovery.test.js',
    'tests/source-driven-evidence-discovery.test.js',
    'tests/data-acquisition.test.js'
  ]) {
    assert.ok(benchmark.includes(`      - ${requiredPath}`), `benchmark PR trigger must remain limited to ${requiredPath}`);
  }
});

test('Insight Quality fast contracts gate PR checks while live 100-problem capture remains an explicit benchmark lane', () => {
  const workflow = fs.readFileSync(path.join(workflowDir, 'intelligence-completion-v1.yml'), 'utf8');
  const manualWorkflow = fs.readFileSync(path.join(workflowDir, 'insight-quality-100-problem-manual.yml'), 'utf8');
  assert.equal(manualWorkflow.includes('  pull_request:'), false, 'the expensive 100-problem benchmark must remain manual-only');
  const stepNames = [...workflow.matchAll(/^\\s*- name: (.+)$/gm)].map(match => match[1].trim());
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
  const captureStep = manualWorkflow.split('      - name: Live 100-problem capture\\n')[1]?.split('\\n      - name: ')[0] || '';
  assert.ok(captureStep.includes('VIDIK_DISCOVERY_CAPTURE_PATH=/tmp/vidik-discovery-capture.json'), 'the benchmark capture step must write its fixture');
  assert.ok(captureStep.includes('node --test tests/insight-quality-battery.test.js'), 'the benchmark capture step must execute the 100-problem battery');
  assert.match(manualWorkflow, /actions\\/upload-artifact@v4/);
  assert.match(manualWorkflow, /if:\\s*always\\(\\)/);
  assert.match(manualWorkflow, /\\/tmp\\/vidik-discovery-capture\\.json/);
  assert.match(manualWorkflow, /retention-days:\\s*7/);
  assert.match(manualWorkflow, /capture:\\n[\\s\\S]*?replay:\\n\\s+needs: capture/);
  assert.match(manualWorkflow, /VIDIK_DISCOVERY_CAPTURE_JOURNAL_PATH=/);
  assert.ok(manualWorkflow.includes('finalize-discovery-capture-journal.js'));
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
