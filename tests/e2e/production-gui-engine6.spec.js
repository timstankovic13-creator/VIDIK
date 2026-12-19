const { test, expect } = require('@playwright/test');

test.describe('VIDIK production decision workspace', () => {
  test('renders the current answer-first decision workspace and real decision chain', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('.hero')).toBeVisible();
    await expect(page.locator('#decisionProblem')).toBeVisible();
    await expect(page.locator('#answerFirst')).toBeVisible();
    await expect(page.locator('#pipeline')).toBeAttached();
    await expect(page.locator('#pipeline')).toContainText('Verified evidence');
    await expect(page.locator('#pipeline')).toContainText('problem-relevance gate');
    await expect(page.locator('#pipeline')).toContainText('optimizer');
    await expect(page.locator('#pipeline')).toContainText('audit');
    await expect(page.locator('.composer-footer')).toContainText('Status quo / current approach');

    const problem = page.locator('#decisionProblem');
    await problem.fill('How should a city reduce violent crime?');
    await expect(problem).toHaveValue('How should a city reduce violent crime?');
    await expect(page.locator('#runDecision')).toBeEnabled();
    await expect(page.locator('#answerFirst')).toHaveText(/\S/);
  });

  test('navigation remains attached to the actual Options, Evidence, Uncertainty and Audit surfaces', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#seeAnalysis').click();
    const destinations = [
      ['Options', 'optionsSection'],
      ['Evidence', 'evidence'],
      ['Uncertainty', 'uncertaintySection'],
      ['Challenge', 'challengeSection'],
      ['Audit', 'auditSection']
    ];
    for (const [label, target] of destinations) {
      const nav = page.locator(`.nav-tab[data-view="${target}"]`);
      await expect(nav).toBeVisible();
      await nav.click();
      await expect(page.locator(`#${target}`)).toBeAttached();
    }
  });
});

test('decision intelligence 9.2 initialization is idempotent', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/index.html');
  await page.addScriptTag({ url: '/js/decision-intelligence-9.2.js' });
  await expect.poll(async () => page.evaluate(() => window.VIDIK_DECISION_INTELLIGENCE_92?.version)).toBe('9.2.0');
  expect(pageErrors.filter(message => /DI92_VERSION/.test(message))).toHaveLength(0);
});
