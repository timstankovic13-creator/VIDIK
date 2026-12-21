'use strict';

(function () {
  const byId = id => document.getElementById(id);
  const form = byId('portfolioModelInput');
  const run = byId('runPortfolioAllocation');
  const status = byId('portfolioStatus');
  const output = byId('portfolioResults');
  if (!form || !run || !status || !output) return;

  function node(tag, className, value) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (value !== undefined) item.textContent = value;
    return item;
  }

  function showBlocked(result) {
    output.replaceChildren();
    output.appendChild(node('h4', '', 'Allocation not produced'));
    const list = node('ul', 'portfolio-failures');
    (result.validation?.failures || []).forEach(item => {
      const reasons = Array.isArray(item.reasons) ? item.reasons.join(', ') : String(item);
      list.appendChild(node('li', '', (item.candidateId ? item.candidateId + ': ' : '') + reasons));
    });
    output.appendChild(list);
    output.appendChild(node('p', 'muted', result.feedback || 'Resolve evidence and model requirements before optimizing.'));
  }

  function renderScenario(parent, label, scenario, unit, effectUnit) {
    const section = node('section', 'portfolio-scenario');
    section.appendChild(node('h4', '', label));
    section.appendChild(node('p', 'portfolio-total', scenario.totalEffect.toLocaleString(undefined, { maximumFractionDigits: 4 }) + ' ' + effectUnit));
    section.appendChild(node('p', 'muted', 'Allocated ' + scenario.budgetUsed.toLocaleString() + ' ' + unit + ' · Remaining ' + scenario.remainingBudget.toLocaleString() + ' ' + unit));
    const list = node('ul', 'portfolio-allocation-list');
    scenario.selected.forEach(item => list.appendChild(node('li', '', item.candidateName + ' · tranche ' + (item.segmentIndex + 1) + ' · ' + item.resource.toLocaleString() + ' ' + unit + ' · ' + item.effect.toLocaleString(undefined, { maximumFractionDigits: 4 }) + ' ' + effectUnit)));
    section.appendChild(list);
    parent.appendChild(section);
  }

  function calculate() {
    output.replaceChildren();
    const api = window.VIDIKDecisionPortfolioOptimizer;
    if (!api || typeof api.evaluatePortfolioAllocation !== 'function') {
      status.textContent = 'The portfolio optimizer did not load. Refresh the page and try again.';
      return;
    }
    const amount = Number(byId('pool')?.value);
    const unit = byId('portfolioCurrency')?.value || 'CAD';
    if (!Number.isFinite(amount) || amount <= 0) {
      status.textContent = 'Enter a positive resource pool in the decision composer first.';
      return;
    }
    let supplied;
    try { supplied = JSON.parse(form.value); }
    catch (error) { status.textContent = 'The evidence model is not valid JSON: ' + error.message; return; }
    if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) {
      status.textContent = 'Supply one JSON object containing candidates and assumptions.';
      return;
    }
    const result = api.evaluatePortfolioAllocation({ budget: { amount, unit }, candidates: supplied.candidates, assumptions: supplied.assumptions });
    if (result.status !== 'OPTIMIZED') {
      status.textContent = 'Blocked by evidence or model requirements. No allocation was generated.';
      showBlocked(result);
      return;
    }
    status.textContent = result.robust
      ? 'All three scenarios agree on the tranche allocation. This is analysis, not an approved recommendation.'
      : 'The allocation changes across uncertainty scenarios. Review sensitivity before making a decision.';
    output.appendChild(node('p', 'portfolio-robustness', result.robust ? 'Scenario-stable allocation' : 'Uncertainty-sensitive allocation'));
    renderScenario(output, 'Expected / point estimate', result.scenarios.point, unit, result.objective.metric);
    renderScenario(output, 'Downside case', result.scenarios.downside, unit, result.objective.metric);
    renderScenario(output, 'Upside case', result.scenarios.upside, unit, result.objective.metric);
    const costs = node('section', 'portfolio-opportunity-costs');
    costs.appendChild(node('h4', '', 'Next-tranche opportunity costs'));
    if (!result.scenarios.point.opportunityCosts.length) costs.appendChild(node('p', 'muted', 'No further admissible tranche was supplied.'));
    result.scenarios.point.opportunityCosts.forEach(item => costs.appendChild(node('p', '', item.candidateId + ': next tranche ' + item.foregoneNextTrancheEffect + ' ' + item.effectUnit + ' for ' + item.foregoneResource.toLocaleString() + ' ' + unit + (item.fundableWithRemainingBudget ? ' (fits remaining budget)' : ' (exceeds remaining budget)'))));
    output.appendChild(costs);
    output.appendChild(node('p', 'muted', 'Evidence IDs and independence groups are retained in the calculation. This browser workbench does not independently verify supplied evidence, persist a decision, or authorize a recommendation.'));
  }

  run.addEventListener('click', calculate);
  run.dataset.portfolioReady = 'true';
})();
