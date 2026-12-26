import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, loginPage, password, post, verifiedFixture } from './auth-fixtures';
import { platformKeyOrigin } from './verification-origins';

test.afterAll(async () => database.$disconnect());

test('company account verifies its email, resets its password and signs out', async ({ page, request }) => {
  const email = await fixture('company');
  const origin = browserOrigin.company;
  await page.goto(origin + '/account');
  await expect(page).toHaveURL(origin + '/sign-in');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();

  const verify = await capturedToken('company', email, 'verify');
  await page.goto(origin + '/verify-email#token=' + verify);
  await page.getByRole('button', { name: 'Verify your email' }).click();
  await expect(page.getByRole('status')).toContainText('Your email is verified');
  expect(new URL(page.url()).hash).toBe('');
  await loginPage(page, 'company', email);

  await page.goto(origin + '/forgot-password');
  await page.getByRole('textbox', { name: 'Email address' }).fill(email);
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByRole('status')).toContainText('If the account is eligible');

  const newPassword = randomBytes(24).toString('base64url');
  const reset = await capturedToken('company', email, 'reset');
  await page.goto(origin + '/reset-password#token=' + reset);
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Choose a new password' }).click();
  await expect(page.getByRole('status')).toContainText('Password updated');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(401);
  expect((await post(request, 'company', 'reset-password', { token: reset, password })).status()).toBe(400);
  await loginPage(page, 'company', email, newPassword);
  await page.getByRole('link', { name: 'Account security' }).click();
  await expect(page.getByRole('heading', { name: 'Account security' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(origin + '/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('admin resumes a session after access-cookie expiry and changes its password', async ({ page, context, request }) => {
  const email = await verifiedFixture(request, 'platform');
  const origin = browserOrigin.platform;
  await page.goto(origin);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await loginPage(page, 'platform', email);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await context.clearCookies({ name: 'platform_access' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Resume your session' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume your session' }).click();
  await expect(page.getByRole('heading', { name: 'Platform administration' })).toBeVisible();

  await page.goto(origin + '/account');
  await page.getByLabel('Current password').fill(password);
  const next = randomBytes(24).toString('base64url');
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page).toHaveURL(origin + '/sign-in');
  await loginPage(page, 'platform', email, next);
});

test('platform security keys activate after two enrollments and require a fresh authenticator assertion', async ({ page, context, request }) => {
  const email = await verifiedFixture(request, 'platform');
  const origin = platformKeyOrigin;
  const signIn = async () => {
    await page.goto(origin + '/sign-in');
    await page.getByRole('textbox', { name: /البريد الإلكتروني|Email address/ }).fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.getByRole('button', { name: /^(تسجيل الدخول|Sign in)$/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: /إدارة المنصة|Platform administration/ })).toBeVisible();
  };
  await signIn();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const addKey = () => cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'usb', hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });

  const enrolledSession = (await context.cookies()).find((cookie) => cookie.name === 'platform_access');
  expect(enrolledSession).toBeDefined();
  const formerSession = () => request.get(apiOrigin + '/api/v1/auth/platform/session', {
    headers: { Cookie: 'platform_access=' + enrolledSession!.value },
  });
  await page.goto(origin + '/account');
  const changeLanguage = page.getByRole('button', { name: 'تبديل اللغة' });
  if (await changeLanguage.isVisible()) await changeLanguage.click();
  const enroll = async () => {
    await page.getByLabel('Password to register a key').fill(password);
    await page.getByRole('button', { name: 'Register security key' }).click();
  };

  const first = await addKey();
  await enroll();
  await expect(page.getByText('One key registered.', { exact: false })).toBeVisible();
  expect((await formerSession()).status()).toBe(200);
  await cdp.send('WebAuthn.removeVirtualAuthenticator', first);
  await addKey();
  await enroll();
  await expect(page).toHaveURL(origin + '/sign-in');
  expect((await formerSession()).status()).toBe(401);

  const oldOrigin = await post(request, 'platform', 'login', { email, password });
  expect(oldOrigin.status()).toBe(202);
  expect(await oldOrigin.json()).toEqual({ signInOrigin: origin });
  const passwordOnly = await post(request, 'platform', 'login', { email, password }, { Origin: origin });
  expect(passwordOnly.status()).toBe(202);
  expect(passwordOnly.headers()['set-cookie']).toBeUndefined();
  const unused = await passwordOnly.json();
  expect(unused.options.userVerification).toBe('required');
  const ceremony = page.waitForRequest((item) => item.url() === origin + '/auth-api/platform-key-login');
  await signIn();
  const identity = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'platform', email } } });
  expect(await database.authSession.count({
    where: { identityId: identity.id, revokedAt: null, platformKeyAuthenticatedAt: { not: null } },
  })).toBe(1);
  expect(await database.platformAudit.count({ where: { subject: identity.id, action: 'security.key_enrolled' } })).toBe(2);
  const sent = (await ceremony).postDataJSON();
  expect((await post(request, 'platform', 'platform-key-login', sent, { Origin: origin })).status()).toBe(401);
  expect((await post(request, 'platform', 'platform-key-login', { ...sent, ticket: unused.ticket }, { Origin: origin })).status()).toBe(401);
  expect((await post(request, 'company', 'platform-key-login', sent)).status()).toBe(403);

  expect((await post(request, 'platform', 'request-reset', { email })).status()).toBe(204);
  const reset = await capturedToken('platform', email, 'reset');
  const replacement = randomBytes(24).toString('base64url');
  expect((await post(request, 'platform', 'reset-password', { token: reset, password: replacement })).status()).toBe(204);
  const afterReset = await post(request, 'platform', 'login', { email, password: replacement }, { Origin: origin });
  expect(afterReset.status()).toBe(202);
  expect(afterReset.headers()['set-cookie']).toBeUndefined();
});

test('platform recovery requires two independent approvals and two replacement keys', async ({ page, browser, request }) => {
  test.setTimeout(120_000);
  const origin = platformKeyOrigin;
  const signIn = async (screen: Page, email: string) => {
    await screen.goto(origin + '/sign-in');
    await screen.getByRole('textbox', { name: /البريد الإلكتروني|Email address/ }).fill(email);
    await screen.locator('input[name=password]').fill(password);
    await screen.getByRole('button', { name: /^(تسجيل الدخول|Sign in)$/ }).click();
    await expect(screen.getByRole('heading', { level: 1, name: /إدارة المنصة|Platform administration/ })).toBeVisible();
  };
  const enterOperator = async (screen: Page) => {
    const email = await verifiedFixture(request, 'platform');
    await signIn(screen, email);
    const cdp = await screen.context().newCDPSession(screen);
    await cdp.send('WebAuthn.enable');
    const addKey = () => cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'usb', hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    let active = await addKey();
    const switchKey = async () => {
      await cdp.send('WebAuthn.removeVirtualAuthenticator', active);
      active = await addKey();
    };
    await screen.goto(origin + '/account');
    const language = screen.getByRole('button', { name: 'تبديل اللغة' });
    if (await language.isVisible()) await language.click();
    const enroll = async () => {
      await screen.getByLabel('Password to register a key').fill(password);
      await screen.getByRole('button', { name: 'Register security key' }).click();
    };
    await enroll();
    await expect(screen.getByText('One key registered.', { exact: false })).toBeVisible();
    await switchKey();
    await enroll();
    await expect(screen).toHaveURL(origin + '/sign-in');
    await signIn(screen, email);
    await screen.goto(origin + '/account');
    return { email, switchKey };
  };
  const postFrom = (screen: Page, action: string, data: object) =>
    screen.request.post(origin + '/auth-api/' + action, { data, headers: { Origin: origin } });
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const firstPage = await first.newPage();
    const secondPage = await second.newPage();
    const subject = await enterOperator(page);
    await enterOperator(firstPage);
    await enterOperator(secondPage);

    await page.getByLabel('Password for recovery codes').fill(password);
    await page.getByRole('button', { name: 'Generate new recovery codes' }).click();
    const code = page.getByRole('region', { name: 'Security keys' }).locator('code').first();
    await expect(code).toBeVisible();
    const saved = await code.innerText();
    const backupCode = await page.getByRole('region', { name: 'Security keys' }).locator('code').nth(1).innerText();
    expect(await database.platformRecoveryCode.findUnique({ where: { hash: saved } })).toBeNull();
    const previous = await postFrom(page, 'login', { email: subject.email, password });
    expect(previous.status()).toBe(202);
    const oldIds = (await previous.json()).options.allowCredentials.map((key: { id: string }) => key.id);

    await page.goto(origin + '/platform-recovery');
    await page.getByLabel('Email address').fill(subject.email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Saved recovery code').fill(saved);
    await page.getByRole('button', { name: 'Request recovery' }).click();
    const card = page.getByRole('status').filter({ hasText: 'Share the request ID' });
    await expect(card).toBeVisible();
    const [id, expiredToken] = await card.locator('code').allTextContents();
    expect((await postFrom(page, 'platform-recovery-review', { id, caseReference: 'SELF-01' })).status()).toBe(403);
    expect((await postFrom(page, 'platform-recovery-enroll', { token: expiredToken })).status()).toBe(401);

    await firstPage.getByLabel('Recovery request ID').fill(id);
    await firstPage.getByRole('button', { name: 'Review recovery request' }).click();
    await expect(firstPage.getByRole('status').filter({ hasText: subject.email })).toContainText('0/2');
    await firstPage.getByLabel('Identity verification reference').fill('LOCAL-01');
    await firstPage.getByRole('button', { name: 'Approve recovery request' }).click();
    await expect(firstPage.getByRole('status').filter({ hasText: subject.email })).toContainText('1/2');
    const duplicate = await postFrom(firstPage, 'platform-recovery-review', { id, caseReference: 'LOCAL-01' });
    expect(await duplicate.json()).toMatchObject({ approvals: 1, approved: false });
    expect((await postFrom(page, 'platform-recovery-enroll', { token: expiredToken })).status()).toBe(401);
    const approved = await postFrom(secondPage, 'platform-recovery-review', { id, caseReference: 'LOCAL-02' });
    expect(await approved.json()).toMatchObject({ approvals: 2, approved: true });
    expect((await page.request.get(origin + '/auth-api/session')).status()).toBe(401);
    expect((await postFrom(page, 'login', { email: subject.email, password })).status()).toBe(401);

    await database.platformRecovery.update({ where: { id }, data: { expiresAt: new Date(0) } });
    expect((await postFrom(page, 'platform-recovery-enroll', { token: expiredToken })).status()).toBe(401);
    expect((await postFrom(page, 'login', { email: subject.email, password })).status()).toBe(401);
    const restarted = await postFrom(page, 'platform-recovery-request', { email: subject.email, password, code: backupCode });
    expect(restarted.status()).toBe(201);
    const { id: replacementId, token } = await restarted.json();
    const firstReview = await postFrom(firstPage, 'platform-recovery-review', { id: replacementId, caseReference: 'LOCAL-03' });
    expect(await firstReview.json()).toMatchObject({ approvals: 1, approved: false });
    const secondReview = await postFrom(secondPage, 'platform-recovery-review', { id: replacementId, caseReference: 'LOCAL-04' });
    expect(await secondReview.json()).toMatchObject({ approvals: 2, approved: true });
    await page.getByLabel('Recovery ticket').fill(token);
    await subject.switchKey();
    await page.getByRole('button', { name: 'Register replacement key' }).click();
    await expect(page.getByText('One replacement key registered.')).toBeVisible();
    expect((await postFrom(page, 'login', { email: subject.email, password })).status()).toBe(401);
    await subject.switchKey();
    await page.getByRole('button', { name: 'Register replacement key' }).click();
    await expect(page.getByText('Both keys are registered.', { exact: false })).toBeVisible();
    expect((await page.request.get(origin + '/auth-api/session')).status()).toBe(401);
    const next = await postFrom(page, 'login', { email: subject.email, password });
    expect(next.status()).toBe(202);
    const newIds = (await next.json()).options.allowCredentials.map((key: { id: string }) => key.id);
    expect(newIds).toHaveLength(2);
    expect(newIds.filter((key: string) => oldIds.includes(key))).toEqual([]);
    await signIn(page, subject.email);
    expect((await postFrom(page, 'platform-recovery-enroll', { token })).status()).toBe(401);
    expect((await postFrom(page, 'platform-recovery-request', { email: subject.email, password, code: saved })).status()).toBe(401);
    const identity = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'platform', email: subject.email } } });
    expect(await database.platformAudit.count({ where: { subject: identity.id, action: 'security.recovery_approved' } })).toBe(4);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});
