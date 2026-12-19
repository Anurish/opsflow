import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { password, type Person } from '../procurement-fixture';
import { draftPurchase, setupPurchasing, today } from '../purchasing-fixture';

const screenshots = process.env.PAYABLES_SCREENSHOT_DIR ?? 'test-results/screenshots/phase-4';

async function signIn(page: Page, person: Person) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(person.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + person.name.split(' ')[0] })).toBeVisible();
}

async function capture(page: Page, name: string) {
  expect(await page.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const options = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
  const results = await new AxeBuilder({ page }).withTags(options).analyze();
  expect.soft(results.violations.map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: screenshots + '/' + name + '.png', fullPage: true, animations: 'disabled' });
}

test('takes a requisition through approval, receipt, invoice matching and simulated settlement', async ({ page, browser }) => {
  test.setTimeout(120000);
  const fixture = await setupPurchasing('Payables browser');
  const request = await draftPurchase(fixture, '4', '20');
  const path = '/app/requisitions?id=' + request.id;
  await mkdir(screenshots, { recursive: true });
  const employeeContext = await browser.newContext();
  const managerContext = await browser.newContext();
  const financeContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });

  try {
    const employee = await employeeContext.newPage();
    await signIn(employee, fixture.employee);
    await employee.getByRole('button', { name: /Switch organization/ }).click();
    await employee.getByRole('dialog').getByRole('button', { name: fixture.organization.name }).click();
    await expect(employee.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(fixture.organization.name);
    await employee.goto(path);
    await employee.getByRole('button', { name: 'Submit request' }).click();
    await employee.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(employee.getByText('Pending approval', { exact: true })).toBeVisible();
    await employee.goto('/app/supplier-invoices');
    await expect(employee.getByRole('heading', { name: 'Access restricted' })).toBeVisible();

    const manager = await managerContext.newPage();
    await signIn(manager, fixture.manager);
    await manager.goto(path);
    await manager.getByRole('button', { name: 'Review decision' }).click();
    await manager.getByLabel('Approval comment').fill('Approved facilities replacement.');
    await manager.getByRole('button', { name: 'Record decision', exact: true }).click();
    await expect(manager.getByText('Approved', { exact: true }).first()).toBeVisible();

    await signIn(page, fixture.owner);
    await page.goto('/app/purchase-orders?new=1');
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

    const finance = await financeContext.newPage();
    await signIn(finance, fixture.finance);
    await finance.goto(orderUrl);
    await finance.getByRole('button', { name: 'Record goods receipt' }).click();
    await finance.getByRole('dialog').getByLabel('Delivery reference').fill('Receiving ticket 328');
    await finance.getByRole('dialog').getByLabel(/^Accepted for MOB-CART-40/).fill('4');
    await finance.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(finance.getByText('Received', { exact: true })).toBeVisible();

    await finance.goto('/app/accounts-payable');
    await finance.getByRole('link', { name: 'New supplier invoice' }).click();
    await finance.getByRole('button', { name: 'Find issued orders' }).click();
    await finance.getByRole('button', { name: /PO-000001.*Morrow Office Supply/ }).click();
    await finance.getByLabel('Supplier invoice number').fill('SUP-2026-0438');
    await finance.getByLabel('Due date').fill(today());
    await finance.getByLabel(/^Billed quantity for MOB-CART-40/).fill('4');
    await finance.getByLabel(/^Billed unit price for MOB-CART-40/).fill('20');
    await finance.getByRole('button', { name: 'Save draft invoice' }).click();
    await expect(finance.getByRole('heading', { name: 'SUP-2026-0438' })).toBeVisible();
    await finance.getByRole('button', { name: 'Attach PDF' }).click();
    await finance.getByRole('dialog').getByLabel('Invoice PDF').setInputFiles({
      name: 'supplier-invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n')
    });
    await finance.getByRole('button', { name: 'Upload invoice PDF' }).click();
    await expect(finance.getByRole('link', { name: 'supplier-invoice.pdf' })).toBeVisible();
    await finance.getByRole('button', { name: 'Run three-way matching' }).click();
    await finance.getByRole('dialog').getByRole('button', { name: 'Run three-way matching' }).click();
    await expect(finance.getByText('Within policy')).toBeVisible();
    await capture(finance, 'matching-desktop');
    await finance.getByRole('button', { name: 'Approve for payment' }).click();
    await finance.getByRole('dialog').getByRole('textbox', { name: 'Reason' }).fill('Approved after checking accepted quantity and price.');
    await finance.getByRole('dialog').getByRole('button', { name: 'Approve for payment' }).click();
    await expect(finance.getByText('Expenditure recognized')).toBeVisible();
    const invoiceUrl = finance.url();

    await finance.getByRole('button', { name: 'Authorize simulated payment' }).click();
    const authorizing = finance.getByRole('dialog');
    await authorizing.getByLabel('Payment amount').fill('30');
    await authorizing.getByLabel('Authorization reason').fill('First simulated settlement.');
    await authorizing.getByRole('button', { name: 'Confirm simulated payment' }).click();
    await expect(finance.getByText('Partially paid', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(finance.getByText('USD 50.00', { exact: true })).toBeVisible();
    await finance.setViewportSize({ width: 390, height: 844 });
    await finance.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await finance.getByRole('button', { name: 'Authorize simulated payment' }).click();
    await authorizing.getByLabel('Authorization reason').fill('Final simulated settlement.');
    await authorizing.getByRole('button', { name: 'Confirm simulated payment' }).click();
    await expect(finance.getByText('Paid', { exact: true })).toBeVisible({ timeout: 20000 });
    await finance.evaluate(() => scrollTo(0, 0));
    await capture(finance, 'settled-invoice-mobile-dark');

    await finance.goto('/app/supplier-payments');
    const transaction = finance.getByRole('button', { name: 'View simulated transaction for SUP-2026-0438' }).first();
    await transaction.click();
    await finance.getByRole('button', { name: 'Reconcile payment' }).click();
    await finance.getByRole('button', { name: 'Reconcile transaction' }).click();
    await expect(finance.getByRole('dialog').getByText('Reconciled')).toBeVisible();
    await finance.keyboard.press('Escape');
    await finance.goto(invoiceUrl);
    await expect(finance.getByText('USD 80.00', { exact: true }).first()).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/app/budgets');
    const fiscal = page.getByRole('row').filter({ hasText: 'FY 2099 facilities' });
    await expect(fiscal.getByRole('cell', { name: 'USD 80.00', exact: true })).toBeVisible();
    await capture(page, 'budget-spend-desktop');
  } finally {
    await Promise.all([employeeContext.close(), managerContext.close(), financeContext.close()]);
  }
});
