import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { password, setup, type Person } from '../procurement-fixture';

async function signIn(page: Page, person: Person) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(person.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + person.name.split(' ')[0] })).toBeVisible();
}

const screenshotDir = process.env.PROCUREMENT_SCREENSHOT_DIR ?? 'test-results/screenshots/phase-2';
async function inspect(page: Page, filename: string) {
  await expect(page.getByRole('main')).toBeVisible();
  expect(await page.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect.soft(result.violations.map(rule => ({ id: rule.id, elements: rule.nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: screenshotDir + '/' + filename + '.png', fullPage: true, animations: 'disabled' });
}

test('procurement configuration, requisition and multi-role approval work through the production UI', async ({ page, browser }) => {
  test.setTimeout(120000);
  const fixture = await setup('Procurement browser', false);
  await mkdir(screenshotDir, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, fixture.owner);
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await nav.getByRole('link', { name: 'Supplier directory' }).click();
  await page.getByRole('button', { name: 'New supplier' }).click();
  await expect(page.getByLabel('Supplier name')).toBeFocused();
  await page.getByLabel('Supplier name').fill('Morrow Office Supply');
  await page.getByLabel('Tax identifier').fill('BROWSER-1027');
  await page.getByLabel('Payment terms').fill('Net 30');
  await page.getByLabel('Categories').fill('Office equipment, Facilities');
  await page.getByRole('button', { name: 'Add contact' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Casey Lane');
  await page.getByLabel('Email', { exact: true }).fill('casey@example.test');
  await page.getByRole('button', { name: 'Add address' }).click();
  await page.getByLabel('Address label').fill('Main warehouse');
  await page.getByLabel('Street address').fill('420 Test Avenue');
  await page.getByLabel('City', { exact: true }).fill('Portland');
  await page.getByLabel('Postal code').fill('97035');
  await page.getByLabel('Country').fill('United States');
  await page.getByRole('button', { name: 'Save supplier' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Supplier created.' })).toBeVisible();
  await page.getByRole('link', { name: 'View Morrow Office Supply' }).click();
  await expect(page.getByRole('heading', { name: 'Morrow Office Supply' })).toBeVisible();
  await expect(page.getByText('Main warehouse')).toBeVisible();
  await inspect(page, 'supplier-desktop');
  await page.getByRole('button', { name: 'Edit supplier' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Edit supplier' })).toBeFocused();

  await nav.getByRole('link', { name: 'Catalogue', exact: true }).click();
  await page.getByRole('button', { name: 'New catalogue item' }).click();
  await page.getByLabel('Item name').fill('Mobile storage cart');
  await page.getByLabel('SKU', { exact: true }).fill('MOB-CART-40');
  await page.getByLabel('Category', { exact: true }).fill('Storage');
  await page.getByLabel('Unit of measurement').fill('each');
  await page.getByLabel('Estimated unit price').fill('60.125');
  await page.getByLabel('Currency').fill('USD');
  await page.getByLabel('Description').fill('Lockable three-tier supply cart');
  await page.getByRole('button', { name: 'Find suppliers' }).click();
  await page.getByRole('button', { name: 'Morrow Office Supply' }).click();
  await page.getByRole('button', { name: 'Save catalogue item' }).click();
  await expect(page.getByRole('button', { name: 'View Mobile storage cart' })).toBeVisible();

  await nav.getByRole('link', { name: 'Department budgets' }).click();
  await page.getByRole('button', { name: 'New budget' }).click();
  const budget = page.getByRole('dialog');
  await budget.getByLabel('Fiscal period label').fill('FY 2099 facilities');
  await budget.getByLabel('Department').selectOption(fixture.team.id);
  await budget.getByLabel('Period start').fill('2099-01-01');
  await budget.getByLabel('Period end').fill('2099-12-31');
  await budget.getByLabel('Currency').fill('USD');
  await budget.getByLabel('Allocated amount').fill('1000');
  await budget.getByRole('button', { name: 'Create budget' }).click();
  await expect(page.getByText('FY 2099 facilities')).toBeVisible();

  await nav.getByRole('link', { name: 'Approval workflows' }).click();
  await page.getByRole('button', { name: 'New workflow' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('combobox', { name: 'Department', exact: true }).selectOption(fixture.team.id);
  await editor.getByLabel('Currency').fill('USD');
  await editor.getByLabel('Stage 1 name').fill('Department review');
  await editor.getByRole('button', { name: 'Add stage' }).click();
  await editor.getByLabel('Stage 2 name').fill('Finance review');
  await editor.getByLabel('Stage 2 role').selectOption('FINANCE_OFFICER');
  await editor.getByLabel('Stage 2 scope').selectOption('ORGANIZATION');
  await editor.getByLabel('Stage 2 minimum amount').fill('100');
  await editor.getByRole('button', { name: 'Publish workflow' }).click();
  await expect(page.getByText('Workflow version 1 published.')).toBeVisible();
  await inspect(page, 'workflows-desktop');

  const employeeContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const managerContext = await browser.newContext();
  const financeContext = await browser.newContext();
  try {
    const employee = await employeeContext.newPage();
    await signIn(employee, fixture.employee);
    await employee.getByRole('button', { name: /Switch organization/ }).click();
    await employee.getByRole('dialog').getByRole('button', { name: fixture.organization.name }).click();
    await expect(employee.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(fixture.organization.name);
    await expect(employee.getByRole('link', { name: 'Approval workflows' })).toHaveCount(0);
    await employee.getByRole('link', { name: 'Purchase requisitions' }).click();
    await employee.getByRole('link', { name: 'New purchase request' }).click();
    await employee.getByLabel('Currency').fill('USD');
    await employee.getByLabel('Required delivery date').fill('2099-07-01');
    await employee.getByRole('button', { name: 'Find active suppliers' }).click();
    await employee.getByRole('button', { name: 'Morrow Office Supply' }).click();
    await employee.getByLabel('Business justification').fill('Replace worn storage carts used by the facilities team.');
    await employee.getByRole('button', { name: 'Find catalogue items' }).click();
    await employee.getByRole('button', { name: /Mobile storage cart/ }).click();
    await employee.getByLabel('Quantity for line 1').fill('2');
    await employee.getByRole('button', { name: 'Save draft' }).click();
    await expect(employee.getByRole('heading', { name: /^PR-/ })).toBeVisible();
    const requestUrl = employee.url();
    await employee.getByRole('button', { name: 'Submit request' }).click();
    await employee.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(employee.getByText('Pending approval', { exact: true })).toBeVisible();
    await expect(employee.getByRole('button', { name: 'Review decision' })).toHaveCount(0);
    await inspect(employee, 'request-desktop');

    const manager = await managerContext.newPage();
    await signIn(manager, fixture.manager);
    await manager.getByRole('link', { name: 'Pending approvals' }).click();
    await manager.getByRole('link', { name: /^View PR-/ }).click();
    await manager.getByRole('button', { name: 'Review decision' }).click();
    await manager.getByLabel('Approval comment').fill('Replacement confirmed by Facilities.');
    await manager.getByRole('button', { name: 'Record decision', exact: true }).click();
    await expect(manager.getByText('Replacement confirmed by Facilities.')).toBeVisible();
    await expect(manager.getByText(/Awaiting decision/)).toBeVisible();

    const finance = await financeContext.newPage();
    await signIn(finance, fixture.finance);
    await finance.getByRole('link', { name: 'Pending approvals' }).click();
    await finance.getByRole('link', { name: /^View PR-/ }).click();
    await finance.getByRole('button', { name: 'Review decision' }).click();
    await finance.getByLabel('Approval comment').fill('Funds available under the facilities budget.');
    await finance.getByRole('button', { name: 'Record decision', exact: true }).click();
    await expect(finance.getByText('Funds available under the facilities budget.')).toBeVisible();
    await expect(finance.getByRole('button', { name: 'Review decision' })).toHaveCount(0);

    await page.setViewportSize({ width: 820, height: 1080 });
    await page.goto('/app/budgets');
    const budgetRow = page.getByRole('row').filter({ hasText: 'FY 2099 facilities' });
    await expect(budgetRow.getByText('USD 120.25', { exact: true }).first()).toBeVisible();
    await expect(budgetRow.getByText('USD 879.75', { exact: true }).first()).toBeVisible();
    await inspect(page, 'budgets-tablet');

    await employee.setViewportSize({ width: 390, height: 844 });
    await employee.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await employee.goto(requestUrl);
    await expect(employee.getByText('Funds available under the facilities budget.')).toBeVisible();
    await expect(employee.getByRole('columnheader', { name: 'Quantity' })).toHaveCount(0);
    await inspect(employee, 'request-mobile-dark');
    await employee.getByRole('button', { name: 'Open navigation' }).click();
    await employee.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Notifications' }).click();
    await expect(employee.getByRole('link', { name: 'Request approved' })).toBeVisible();
    const notice = employee.getByRole('listitem').filter({ has: employee.getByRole('link', { name: 'Request approved' }) });
    await notice.getByRole('button', { name: 'Mark as read' }).click();
    await expect(notice.getByText('Read', { exact: true })).toBeVisible();
  } finally {
    await Promise.all([employeeContext.close(), managerContext.close(), financeContext.close()]);
  }
});
