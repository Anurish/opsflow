import AxeBuilder from '@axe-core/playwright';
import { mkdir, readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { reportingData } from '../analytics-fixture';
import { call, password, type Person } from '../procurement-fixture';
import { draftPurchase } from '../purchasing-fixture';

const screenshots = process.env.ANALYTICS_SCREENSHOT_DIR ?? 'test-results/screenshots/phase-5';
async function signIn(page: Page, member: Person) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(member.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name:'Sign in', exact:true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + member.name.split(' ')[0] })).toBeVisible();
}
async function capture(page: Page, name: string) {
  expect(await page.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect.soft(results.violations.map(rule => [rule.id, rule.nodes.map(node => node.target)])).toEqual([]);
  await page.screenshot({ path:screenshots + '/' + name + '.png', fullPage:true, animations:'disabled' });
}

test('reports, audit and live updates use workspace records across desktop, tablet and mobile', async ({ page, browser }) => {
  test.setTimeout(115000);
  const fixture = await reportingData('Analytics browser');
  await mkdir(screenshots, { recursive:true });
  await page.setViewportSize({ width:1440, height:1000 });
  await signIn(page, fixture.owner);
  await expect(page.getByRole('heading', { name:'Operations overview' })).toBeVisible();
  await expect(page.getByText('Procurement expenditure', { exact:true })).toBeVisible();
  await expect(page.getByRole('heading', { name:'Budget balances' })).toBeVisible();
  const mark = page.getByRole('button', { name:/Spent USD 25/ }).first();
  await mark.focus();
  await expect(mark).toBeFocused();
  await page.keyboard.press('Tab');
  await page.evaluate(() => scrollTo(0,0));
  await capture(page, 'operations-desktop');

  await page.getByLabel('From', { exact:true }).fill(fixture.day);
  await page.getByLabel('To', { exact:true }).fill(fixture.day);
  await page.getByRole('button', { name:'Apply filters' }).click();
  await expect(page.getByText('USD 25.0000', { exact:true }).first()).toBeVisible();
  await page.getByRole('link', { name:'View reports' }).click();
  await page.getByRole('combobox', { name:'Report', exact:true }).selectOption('ageing', { timeout:12000 });
  await expect(page.getByRole('row').filter({ hasText:'31-60' })).toContainText('15.0000');
  for (const format of ['CSV','PDF']) {
    const download = page.waitForEvent('download', { timeout:12000 });
    await page.getByRole('button', { name:format, exact:true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('opsflow-ageing.' + format.toLowerCase());
    const path = test.info().outputPath(file.suggestedFilename());
    await file.saveAs(path);
    if (format === 'CSV') expect(await readFile(path, 'utf8')).toMatch(/"USD","31-60","1","15(?:\.0+)?"/);
  }
  await page.setViewportSize({ width:820, height:1000 });
  await capture(page, 'reports-tablet');
  await page.setViewportSize({ width:1440, height:1000 });
  await page.getByRole('link', { name:'Audit history', exact:true }).click();
  await page.getByRole('searchbox', { name:'Search audit history' }).fill('allocation changed');
  await page.getByRole('button', { name:'Apply filters' }).click();
  const event = page.getByRole('row').filter({ hasText:'Allocation changed' });
  await expect(event).toBeVisible();
  await event.getByText('View details').click();
  await expect(event.getByText('1100', { exact:true }).first()).toBeVisible();
  await capture(page, 'audit-desktop');

  const context = await browser.newContext({ viewport:{ width:390, height:844 }, colorScheme:'dark', reducedMotion:'reduce' });
  try {
    const manager = await context.newPage();
    await signIn(manager, fixture.manager);
    await manager.getByRole('link', { name:/Open notifications/ }).click();
    await expect(manager.getByText('Live updates', { exact:true })).toBeVisible();
    const draft = await draftPurchase(fixture, '1', '20');
    const response = manager.waitForResponse(result => result.url().includes('/notifications?') && result.ok(), { timeout:10000 });
    await call(fixture.employee, fixture.procurement + '/requisitions/' + draft.id + '/submit', 200, 'POST', { revision:draft.revision });
    await response;
    const notice = manager.getByRole('listitem').filter({ hasText:'PR-' + draft.id.slice(0,8).toUpperCase() });
    await expect(notice.getByRole('link', { name:'Approval required' })).toBeVisible();
    await capture(manager, 'notifications-mobile-dark');
    const unread = manager.locator('.notification-bell span');
    const previous = Number(await unread.textContent());
    await notice.getByRole('button', { name:'Mark as read' }).click();
    await expect(notice.getByText('Read', { exact:true })).toBeVisible();
    if (previous > 1) await expect(unread).toHaveText(String(previous - 1));
    else await expect(unread).toHaveCount(0);
  } finally { await context.close(); }

  await page.setViewportSize({ width:390, height:844 });
  await page.emulateMedia({ colorScheme:'dark', reducedMotion:'reduce' });
  await page.goto('/app');
  await expect(page.getByRole('heading', { name:'Budget balances' })).toBeVisible();
  await capture(page, 'operations-mobile-dark');
});
