import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { password, type Person } from '../procurement-fixture';
import { draftPurchase, setupPurchasing } from '../purchasing-fixture';

const captures = process.env.PURCHASING_SCREENSHOT_DIR ?? 'test-results/screenshots/phase-3';

async function signIn(page: Page, person: Person) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(person.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + person.name.split(' ')[0] })).toBeVisible();
}

async function capture(page: Page, name: string) {
  const overflow = await page.locator('html').evaluate(element => element.scrollWidth > element.clientWidth);
  expect(overflow).toBe(false);
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect.soft(accessibility.violations.map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: captures + '/' + name + '.png', fullPage: true, animations: 'disabled' });
}

async function approve(page: Page, requestPath: string, comment: string) {
  await page.goto(requestPath);
  await page.getByRole('button', { name: 'Review decision' }).click();
  await page.getByLabel('Approval comment').fill(comment);
  await page.getByRole('button', { name: 'Record decision', exact: true }).click();
  await expect(page.getByText(comment, { exact: true })).toBeVisible();
}

async function receive(page: Page, reference: string, accepted: string, damaged?: string, rejected?: string) {
  await page.getByRole('button', { name: 'Record goods receipt' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Delivery reference').fill(reference);
  await dialog.getByLabel(/^Accepted for MOB-CART-40/).fill(accepted);
  if (damaged) await dialog.getByLabel(/^Damaged for MOB-CART-40/).fill(damaged);
  if (rejected) await dialog.getByLabel(/^Rejected for MOB-CART-40/).fill(rejected);
  await dialog.getByRole('button', { name: 'Confirm receipt' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'View receipt ' + reference })).toBeVisible();
}

test('approves a requisition, issues an order PDF, receives two deliveries, and reviews low stock', async ({ page, browser }) => {
  test.setTimeout(110000);
  const fixture = await setupPurchasing('Purchasing browser');
  const draft = await draftPurchase(fixture, '6', '25');
  const requestPath = '/app/requisitions?id=' + draft.id;
  await mkdir(captures, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const employeeContext = await browser.newContext();
  const managerContext = await browser.newContext();
  const warehouseContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    const employee = await employeeContext.newPage();
    await signIn(employee, fixture.employee);
    await employee.getByRole('button', { name: /Switch organization/ }).click();
    await employee.getByRole('dialog').getByRole('button', { name: fixture.organization.name }).click();
    await expect(employee.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(fixture.organization.name);
    await employee.goto(requestPath);
    await employee.getByRole('button', { name: 'Submit request' }).click();
    await employee.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(employee.getByText('Pending approval', { exact: true })).toBeVisible();

    const manager = await managerContext.newPage();
    await signIn(manager, fixture.manager);
    await approve(manager, requestPath, 'Replacement approved by Facilities.');
    const warehouse = await warehouseContext.newPage();
    await signIn(warehouse, fixture.finance);
    await approve(warehouse, requestPath, 'Budget confirmed for the order.');

    await signIn(page, fixture.owner);
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Purchase orders' }).click();
    await page.getByRole('link', { name: 'New purchase order' }).click();
    await page.getByRole('button', { name: 'Find approved requisitions' }).click();
    await page.getByRole('button', { name: /PR-.*Morrow Office Supply/ }).click();
    await page.getByRole('button', { name: 'Find destination warehouse' }).click();
    await page.getByRole('button', { name: /Central warehouse/ }).click();
    await page.getByRole('button', { name: 'Create draft order' }).click();
    await expect(page.getByRole('heading', { name: 'PO-000001' })).toBeVisible();
    const orderUrl = page.url();
    await page.getByRole('button', { name: 'Issue order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Issue order' }).click();
    await expect(page.getByText('Issued', { exact: true })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download PDF' }).click();
    expect((await download).suggestedFilename()).toBe('PO-000001.pdf');

    await warehouse.goto(orderUrl);
    await receive(warehouse, 'Truck 418', '3', '1');
    await expect(warehouse.getByText('Partially received', { exact: true })).toBeVisible();
    await capture(warehouse, 'order-desktop');
    await warehouse.setViewportSize({ width: 390, height: 844 });
    await warehouse.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await receive(warehouse, 'Truck 429', '1', undefined, '1');
    await expect(warehouse.getByText('Received', { exact: true })).toBeVisible();
    await expect(warehouse.getByRole('columnheader', { name: 'Accepted' })).toHaveCount(0);
    const latestReceipt = warehouse.getByRole('button', { name: 'View receipt Truck 429' });
    await latestReceipt.scrollIntoViewIfNeeded();
    await expect(latestReceipt).toBeInViewport({ ratio: 0.95 });
    await latestReceipt.click();
    await expect(warehouse.getByRole('dialog')).toContainText(/1 accepted.*0 damaged.*1 rejected/);
    await warehouse.keyboard.press('Escape');
    await expect(latestReceipt).toBeFocused();
    await warehouse.evaluate(() => scrollTo(0, 0));
    await capture(warehouse, 'receipt-mobile-dark');

    await warehouse.setViewportSize({ width: 820, height: 1080 });
    await warehouse.emulateMedia({ colorScheme: 'light' });
    await warehouse.goto('/app/inventory');
    const stock = warehouse.getByRole('row').filter({ hasText: 'Mobile storage cart' });
    await expect(stock.getByText('4 each on hand', { exact: false })).toBeVisible();
    await stock.getByRole('button', { name: 'Set threshold for Mobile storage cart' }).click();
    const threshold = warehouse.getByRole('dialog', { name: 'Set low-stock threshold' });
    await threshold.getByRole('textbox', { name: /^Low-stock threshold/ }).fill('5');
    await threshold.getByRole('button', { name: 'Save threshold' }).click();
    await warehouse.getByRole('link', { name: 'Low-stock alerts' }).click();
    await expect(warehouse.getByRole('heading', { name: 'Low-stock alerts' })).toBeVisible();
    await expect(warehouse.getByRole('row').filter({ hasText: 'Mobile storage cart' })).toBeVisible();
    await capture(warehouse, 'inventory-tablet');

    await page.reload();
    await page.getByRole('button', { name: 'Close order' }).click();
    await page.getByLabel('Reason').fill('Supplier will not replace the damaged or rejected units.');
    await page.getByRole('dialog').getByRole('button', { name: 'Close order' }).click();
    await expect(page.getByText('USD 50.00', { exact: true })).toBeVisible();
    await expect(page.getByText('Closed', { exact: true })).toBeVisible();
  } finally {
    await Promise.all([employeeContext.close(), managerContext.close(), warehouseContext.close()]);
  }
});
