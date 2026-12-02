import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const origin = 'http://localhost:3000';
export const FIREBASE_ENV = Object.freeze([
  'REACT_APP_API_KEY', 'REACT_APP_AUTH_DOMAIN', 'REACT_APP_DATABASE_URL',
  'REACT_APP_PROJECT_ID', 'REACT_APP_STORAGE_BUCKET',
  'REACT_APP_MESSAGING_SENDER_ID', 'REACT_APP_APP_ID',
]);
export const QA_ACCOUNTS = Object.freeze(['inspector', 'ed', 'ip', 'ag', 'visibility-a', 'visibility-b', 'visibility-c', 'visibility-d']);

function accountEnv(account) {
  if (!QA_ACCOUNTS.includes(account)) throw new Error('Unknown QA account; choose a documented QA account alias');
  if (account === 'inspector') return ['MIGRATION_EMAIL', 'MIGRATION_PASSWORD'];
  return [account.startsWith('visibility-') ? 'QA_PASSWORD' : 'MIGRATION_PASSWORD'];
}

export function preflight(account, env = process.env) {
  const keys = [...FIREBASE_ENV, ...accountEnv(account)];
  const missing = keys.filter(key => typeof env[key] !== 'string' || !env[key].trim());
  return { account, missing, ready: missing.length === 0 };
}

function credentials(account, env) {
  const result = preflight(account, env);
  if (!result.ready) throw new Error('QA preflight blocked: missing ' + result.missing.join(', '));
  if (account === 'inspector') return { email: env.MIGRATION_EMAIL, password: env.MIGRATION_PASSWORD };
  if (account.startsWith('visibility-')) return { email: 'knowme.qa.10191547.' + account.slice(-1) + '@example.com', password: env.QA_PASSWORD };
  const email = 'km-qa-' + account + '@example.com';
  const digest = createHash('sha256').update(env.MIGRATION_PASSWORD + '|' + email).digest('hex');
  return { email, password: 'Km' + digest.slice(0, 14) + '!' };
}

function onLogin(page) {
  const url = new URL(page.url());
  if (url.origin !== origin || url.pathname !== '/login') throw new Error('Expected local /login');
}

// Use a fresh browser context/page per role. Never log Playwright raw errors,
// form contents, traces, storageState, or auth responses with credentials.
export async function loginQa(page, account, { env = process.env, timeout = 30000 } = {}) {
  const { email, password } = credentials(account, env);
  if (page.url() !== 'about:blank') throw new Error('QA login requires a fresh about:blank page in a new browser context');
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) throw new Error('QA timeout must be 1000–120000 ms');
  const options = { timeout };
  let step = 'navigate to local /login';
  let authDiagnostic = '';
  const isAuth = url => {
    try { return new URL(url).hostname === 'identitytoolkit.googleapis.com'; } catch { return false; }
  };
  const failed = request => {
    if (!isAuth(request.url())) return;
    const code = request.failure()?.errorText;
    authDiagnostic = 'identitytoolkit.googleapis.com ' + (/^net::ERR_[A-Z0-9_]+$/.test(code || '') ? code : 'request failed');
  };
  const response = res => {
    if (isAuth(res.url()) && res.status() >= 400) authDiagnostic = 'identitytoolkit.googleapis.com HTTP ' + res.status();
  };
  page.on('requestfailed', failed);
  page.on('response', response);
  try {
    await page.goto(origin + '/login', { waitUntil: 'domcontentloaded', timeout });
    onLogin(page);
    step = 'select Ukrainian login interface';
    await page.getByTestId('login-language').selectOption('uk', options);
    const tab = page.getByRole('tab', { name: 'Увійти', exact: true });
    await tab.waitFor({ state: 'visible', timeout });
    if (await tab.getAttribute('aria-selected', options) !== 'true') await tab.click(options);
    if (await tab.getAttribute('aria-selected', options) !== 'true') throw new Error('Login tab not selected');
    step = 'open email form';
    const toggle = page.getByTestId('login-email-toggle');
    if (await toggle.getAttribute('aria-expanded', options) !== 'true') await toggle.click(options);
    const form = page.locator('#login-email-form');
    const passwordField = form.locator('input[name="password"]');
    await passwordField.waitFor({ state: 'visible', timeout });
    onLogin(page);
    step = 'fill documented QA credentials';
    await form.locator('input[name="email"]').fill(email, options);
    onLogin(page);
    await passwordField.fill(password, options);
    onLogin(page);
    step = 'submit email login';
    await form.getByRole('button', { name: 'Увійти', exact: true }).click(options);
    step = 'wait for authenticated navigation and detached password field';
    await page.waitForURL(url => url.origin === origin && url.pathname !== '/login', options);
    await page.locator('input[name="password"]').waitFor({ state: 'detached', timeout });
    // Navigation alone is not proof of permissions. The caller must verify its target
    // protected route, readiness marker and role/allowed-denied behavior separately.
    const landing = new URL(page.url());
    if (landing.origin !== origin || landing.pathname === '/login') throw new Error('Login route not exited');
    return { account, landingPath: landing.pathname };
  } catch (error) {
    // Do not chain the original error: fill/call logs can contain secret values.
    const reason = error?.name === 'TimeoutError' ? 'timeout' : 'failed';
    throw new Error('QA login ' + reason + ' at: ' + step + (authDiagnostic ? '; ' + authDiagnostic : '') + '. Inspect the local login state without exposing credentials; do not retry blindly.');
  } finally {
    page.off('requestfailed', failed);
    page.off('response', response);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== 'preflight') throw new Error('Usage: node scripts/qa-login.mjs preflight ' + QA_ACCOUNTS.join('|'));
    const result = preflight(process.argv[3]);
    console.log(JSON.stringify(result));
    if (!result.ready) process.exitCode = 2;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
