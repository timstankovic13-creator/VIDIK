const { test, expect } = require('@playwright/test');

const validModel = {
  candidates: [{ id: 'prevention', name: 'Prevention', status: 'ADMISSIBLE', effectUnit: 'incidents avoided', resourceUnit: 'CAD', marginalReturns: [{ resource: 40000, effect: 10, uncertainty: { low: 8, high: 12 }, verified: true, evidenceIds: ['causal', 'capacity', 'activity'], sourceIds: ['trial-a', 'registry-b'], independenceGroups: ['research-a', 'government-b'] }] }],
  assumptions: { effectsAdditive: true, interactionEvidenceIds: ['interaction-a', 'interaction-b'], interactionIndependenceGroups: ['research-a', 'government-b'] }
};

async function openWorkbench(page, model) {
  await page.goto('/', { waitUntil: 'commit' });
  // The product intentionally keeps analysis panels hidden until the user opens analysis.
  // Exercise that real entry point before interacting with the portfolio controls.
  await page.locator('#seeAnalysis').click();
  await expect(page.locator('#runPortfolioAllocation')).toHaveAttribute('data-portfolio-ready', 'true');
  await page.locator('#pool').fill('90000');
  await page.locator('#portfolioModelInput').fill(typeof model === 'string' ? model : JSON.stringify(model));
  await page.locator('#runPortfolioAllocation').click();
}

test('portfolio workbench calculates and renders all uncertainty scenarios in the browser', async ({ page }) => {
  await openWorkbench(page, validModel);
  await expect(page.locator('#portfolioStatus')).toContainText('All three scenarios agree');
  await expect(page.locator('#portfolioResults')).toContainText('Expected / point estimate');
  await expect(page.locator('#portfolioResults')).toContainText('Downside case');
  await expect(page.locator('#portfolioResults')).toContainText('Upside case');
  await expect(page.locator('#portfolioResults')).toContainText('does not independently verify supplied evidence');
});

test('portfolio workbench fails closed when independent source lineage is missing', async ({ page }) => {
  const invalid = structuredClone(validModel);
  invalid.candidates[0].marginalReturns[0].sourceIds = ['one-source'];
  await openWorkbench(page, invalid);
  await expect(page.locator('#portfolioStatus')).toContainText('Blocked by evidence');
  await expect(page.locator('#portfolioResults')).toContainText('Allocation not produced');
  await expect(page.locator('#portfolioResults')).toContainText('marginal-segment-source-lineage-incomplete');
});

test('portfolio workbench rejects malformed JSON without displaying stale results', async ({ page }) => {
  await openWorkbench(page, '{broken-json');
  await expect(page.locator('#portfolioStatus')).toContainText('not valid JSON');
  await expect(page.locator('#portfolioResults')).toBeEmpty();
});
