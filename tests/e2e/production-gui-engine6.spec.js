const { test, expect } = require('@playwright/test');

test.describe('VIDIK production decision workspace', () => {
  test('renders the current answer-first decision workspace and real decision chain', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('.hero')).toBeVisible();
    await expect(page.locator('#decisionProblem')).toBeVisible();
    await expect(page.locator('#answerFirst')).toBeVisible();
    await expect(page.locator('#pipeline')).toBeAttached();
    await expect(page.locator('#pipeline')).toContainText('Problem');
    await expect(page.locator('#pipeline')).toContainText('Evidence');
    await expect(page.locator('#pipeline')).toContainText('Decision');
    await expect(page.locator('.composer-footer')).toContainText('Status quo / current approach');

    const problem = page.locator('#decisionProblem');
    await problem.fill('How should a city reduce violent crime?');
    await expect(problem).toHaveValue('How should a city reduce violent crime?');
    await expect(page.locator('#runDecision')).toBeEnabled();
    await expect(page.locator('#answerFirst')).toContainText('Define the problem to evaluate the decision.');
  });

  test('navigation remains attached to the actual Options, Evidence, Uncertainty and Audit surfaces', async ({ page }) => {
    await page.goto('/index.html');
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
