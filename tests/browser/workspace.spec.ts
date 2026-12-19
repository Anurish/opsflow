import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const origin = process.env.TEST_ORIGIN ?? 'http://localhost:3000';
const mail = process.env.TEST_MAIL ?? 'http://localhost:8025';
const email = 'phase1-' + randomUUID().slice(0, 10) + '@demo.opsflow.test';
const password = 'Local-browser-fixture-1!';
const replacement = 'Local-browser-fixture-2!';

async function checkAccessibility(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect.soft(result.violations.map(rule => ({ id: rule.id, elements: rule.nodes.map(node => node.target) }))).toEqual([]);
}

async function signIn(page: Page, address: string, pass: string, navigate = true) {
  if (navigate) await page.goto(origin + '/login');
  await page.getByLabel('Work email').fill(address);
  await page.getByLabel(/^Password/).fill(pass);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function mailLink(emailAddress: string, subject: string, previous?: string) {
  let link: string | undefined;
  await expect.poll(async () => {
    const response = await fetch(mail + '/api/v1/messages');
    const inbox = await response.json() as { messages?: { ID: string; Subject: string; To: { Address: string }[] }[] };
    const matching = inbox.messages?.filter(message => message.Subject === subject &&
      message.To.some(person => person.Address === emailAddress)) ?? [];
    for (const message of matching) {
      const detail = await fetch(mail + '/api/v1/message/' + message.ID);
      const item = await detail.json() as { Text: string };
      link = item.Text.split(/\s+/).find(text => text.startsWith(origin + '/') && text !== previous);
      if (link) return true;
    }
    return false;
  }, { timeout: 20000 }).toBeTruthy();
  return link!;
}
test('registers, verifies by email, resets password and revokes the old browser session', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'Get started' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.getByLabel('Full name').fill('Acceptance User');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  const firstLink = await mailLink(email, 'Verify your OpsFlow email');
  await page.getByRole('button', { name: 'Resend verification email' }).click();
  await expect(page.getByRole('status')).toContainText('we sent a new link');
  await page.goto(await mailLink(email, 'Verify your OpsFlow email', firstLink));
  await page.getByLabel('Registration password').fill(password);
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Email verified');
  await signIn(page, email, password);
  await expect(page.getByRole('heading', { name: 'Create an organization' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByLabel('Organization name').fill('Acceptance ' + randomUUID().slice(0, 8));
  await page.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, Acceptance' })).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back, Acceptance' })).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  const resetContext = await browser.newContext();
  try {
    const reset = await resetContext.newPage();
    await reset.goto(origin + '/forgot');
    await reset.getByLabel('Work email').fill(email);
    await reset.getByRole('button', { name: 'Send reset link' }).click();
    await expect(reset.getByRole('status')).toContainText('email is on its way');
    await reset.goto(await mailLink(email, 'Reset your OpsFlow password'));
    await reset.getByLabel('New password', { exact: true }).fill(replacement);
    await reset.getByRole('button', { name: 'Update password' }).click();
    await expect(reset.getByRole('status')).toContainText('Password updated');
  } finally { await resetContext.close(); }
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in to OpsFlow' })).toBeVisible();
  await signIn(page, email, password);
  await expect(page.getByRole('alert').filter({ hasText: 'Check your email and password' })).toBeVisible();
  await signIn(page, email, replacement);
  await expect(page.getByRole('heading', { name: 'Welcome back, Acceptance' })).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('switches organizations and manages a new department, invitation and employee', async ({ page, browser }) => {
  const demo = process.env.DEMO_PASSWORD;
  if (!demo) throw new Error('Set DEMO_PASSWORD to the seeded local password.');
  const team = 'Workflow ' + randomUUID().slice(0, 8);
  const inviteEmail = 'invite-' + randomUUID().slice(0, 10) + '@demo.opsflow.test';
  await signIn(page, 'owner@demo.opsflow.test', demo);
  await expect(page.getByRole('heading', { name: 'Welcome back, Maya' })).toBeVisible();
  await page.getByRole('button', { name: /Switch organization/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Fieldwork Studio/ }).click();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Fieldwork Studio');
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Departments' }).click();
  await page.getByRole('button', { name: 'New department' }).click();
  await page.getByLabel('Department name').fill(team);
  await page.getByRole('button', { name: 'Create department' }).click();
  await expect(page.getByRole('cell', { name: team, exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Invitations' }).click();
  await page.getByRole('button', { name: 'Invite employee' }).click();
  await page.getByLabel('Work email').fill(inviteEmail);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('status')).toContainText('Invitation sent');
  const invite = await mailLink(inviteEmail, 'You have been invited to an OpsFlow workspace');

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(invite);
    await guest.getByRole('link', { name: 'Create an account' }).click();
    await guest.getByLabel('Full name').fill('Invited Employee');
    await guest.getByLabel('Work email').fill(inviteEmail);
    await guest.getByLabel(/^Password/).fill(password);
    await guest.getByRole('button', { name: 'Create account' }).click();
    await expect(guest.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
    await guest.goto(await mailLink(inviteEmail, 'Verify your OpsFlow email'));
    await guest.getByLabel('Registration password').fill(password);
    await guest.getByRole('button', { name: 'Verify email', exact: true }).click();
    await expect(guest.getByRole('status')).toContainText('Email verified');
    await signIn(guest, inviteEmail, password);
    await guest.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(guest.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Fieldwork Studio');
    await expect(guest.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Invitations' })).toHaveCount(0);
  } finally { await guestContext.close(); }

  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Employees' }).click();
  await page.getByRole('textbox', { name: 'Search employees' }).fill(inviteEmail);
  const employee = page.getByRole('row').filter({ hasText: inviteEmail });
  await employee.getByRole('button', { name: 'Edit Invited Employee' }).click();
  await page.getByRole('dialog').getByRole('combobox', { name: 'Department', exact: true }).selectOption({ label: team });
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Finance Officer', exact: true }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(employee).toContainText(team);
  await expect(employee).toContainText('Finance Officer');
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog').getByRole('textbox', { name: 'Search pages' }).fill('Overview');
  await page.getByRole('dialog').getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, Maya' })).toBeVisible();
});

test('desktop, tablet and mobile screenshots fit the viewport and navigation is keyboard operable', async ({ page }) => {
  const demo = process.env.DEMO_PASSWORD;
  if (!demo) throw new Error('Set DEMO_PASSWORD to the seeded local password.');
  const folder = process.env.SCREENSHOT_DIR ?? 'test-results/screenshots';
  await mkdir(folder, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + '/login');
  await page.getByRole('heading', { name: 'Sign in to OpsFlow' }).waitFor();
  await checkAccessibility(page);
  await page.screenshot({ path: folder + '/login-desktop.png', fullPage: true, animations: 'disabled' });
  await signIn(page, 'owner@demo.opsflow.test', demo);
  await expect(page.getByRole('heading', { name: 'Welcome back, Maya' })).toBeVisible();
  await page.getByRole('button', { name: /Switch organization/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Northline Supply/ }).click();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Northline Supply');
  await expect(page.getByRole('heading', { name: 'Recently joined' })).toBeVisible();
  await checkAccessibility(page);
  await page.screenshot({ path: folder + '/overview-desktop.png', fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 820, height: 1080 });
  await page.goto('/app/employees');
  await expect(page.getByRole('table')).toBeVisible();
  await page.screenshot({ path: folder + '/employees-tablet.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('11–12 of 12')).toBeVisible();
  await page.getByRole('button', { name: 'Name', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
  await page.getByLabel('Filter by role').selectOption('FINANCE_OFFICER');
  await expect(page.getByRole('row', { name: /Avery Morgan/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Maya Chen/ })).toHaveCount(0);
  await page.getByLabel('Filter by role').selectOption('');
  await expect(page.getByText('12 results')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(820);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await checkAccessibility(page);
  await page.screenshot({ path: folder + '/employees-mobile-dark.png', fullPage: true, animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Recently joined' })).toBeVisible();
  await page.screenshot({ path: folder + '/overview-mobile-dark.png', fullPage: true, animations: 'disabled' });
});

test('public navigation identifies the live workspace and planned lifecycle on desktop and mobile', async ({ page }) => {
  const folder = process.env.SCREENSHOT_DIR ?? 'test-results/screenshots';
  await mkdir(folder, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The workspace behind every purchase.');
  const preview = page.getByRole('img', { name: /OpsFlow workspace showing/ });
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByText('Available today', { exact: true }).first()).toBeVisible();
  const banner = page.getByRole('banner');
  await expect(banner.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/login');
  await expect(banner.getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '/register');
  await banner.getByRole('link', { name: 'Lifecycle' }).click();
  await expect(page).toHaveURL(/#lifecycle$/);
  const lifecycle = page.getByRole('region', { name: 'From request to supplier payment.' });
  await expect(lifecycle.getByText('Planned workflow')).toBeVisible();
  await expect(lifecycle.locator('[data-reveal]')).toHaveClass(/section-entered/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(lifecycle.locator('[data-reveal]')).toHaveCSS('animation-name', 'none');
  await expect(lifecycle.getByRole('listitem')).toHaveCount(8);
  await expect(lifecycle.getByRole('heading', { name: 'Supplier payment', exact: true })).toBeVisible();
  await checkAccessibility(page);
  await page.goto('/');
  await page.screenshot({ path: folder + '/public-desktop.png', fullPage: true, animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.site-mobile-menu summary').press('Enter');
  const mobileNavigation = page.getByRole('navigation', { name: 'Mobile navigation' });
  await mobileNavigation.getByRole('link', { name: 'Teams' }).click();
  await expect(page).toHaveURL(/#teams$/);
  await expect(mobileNavigation).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Give each team a clear role.' })).toBeVisible();
  await page.goto('/');
  await checkAccessibility(page);
  await page.screenshot({ path: folder + '/public-mobile.png', fullPage: true, animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to OpsFlow' })).toBeVisible();
  const privateInput = page.getByLabel('Password', { exact: true });
  await expect(privateInput).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(privateInput).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(privateInput).toHaveAttribute('type', 'password');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await checkAccessibility(page);
  await page.screenshot({ path: folder + '/login-mobile.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('link', { name: 'Back to home', exact: true }).click();
  await expect(page).toHaveURL(origin + '/');
});

test('protects old and new workspace links and restores the destination after sign-in', async ({ page }) => {
  const demo = process.env.DEMO_PASSWORD;
  if (!demo) throw new Error('Set DEMO_PASSWORD to the seeded local password.');

  await page.goto('/employees?source=bookmark');
  await expect(page.getByRole('heading', { name: 'Sign in to OpsFlow' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('next')).toBe('/app/employees?source=bookmark');
  await expect(page.getByRole('table')).toHaveCount(0);
  await signIn(page, 'owner@demo.opsflow.test', demo, false);
  await expect(page).toHaveURL(origin + '/app/employees?source=bookmark');
  await expect(page.getByRole('heading', { name: 'Employees' })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page).toHaveURL(origin + '/app');

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The workspace behind every purchase.');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(origin + '/app');
  await expect(page.getByRole('heading', { name: 'Welcome back, Maya' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(origin + '/login');

  await page.goto('/login?next=' + encodeURIComponent('https://example.invalid/'));
  await signIn(page, 'owner@demo.opsflow.test', demo, false);
  await expect(page).toHaveURL(origin + '/app');
  await expect(page.getByRole('heading', { name: 'Welcome back, Maya' })).toBeVisible();
});
