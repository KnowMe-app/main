import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FIREBASE_ENV, QA_ACCOUNTS, preflight, loginQa } from './qa-login.mjs';

const env = Object.fromEntries(FIREBASE_ENV.map(key => [key, 'fixture']));
Object.assign(env, { MIGRATION_EMAIL: 'inspector@example.invalid', MIGRATION_PASSWORD: 'fixture-migration-secret', QA_PASSWORD: 'fixture-qa-secret' });

function fakePage({ expanded = true, selected = true, landing = '/matching', failStep, initial = 'about:blank', redirect } = {}) {
  let url = initial;
  const calls = [], listeners = new Map();
  const record = (name, ...args) => { calls.push([name, ...args]); if (name === failStep) { const e = new Error('fixture-qa-secret'); e.name = 'TimeoutError'; throw e; } };
  const locator = name => ({
    locator: selector => locator(name + ' ' + selector),
    getByRole: (role, opts) => locator(name + ' ' + role + ':' + opts.name),
    selectOption: async value => record(name + ':select', value),
    getAttribute: async attr => attr === 'aria-expanded' ? String(expanded) : String(selected),
    click: async () => { record(name + ':click'); if (name === 'test:login-email-toggle') expanded = true; if (name === 'tab:Увійти') selected = true; },
    fill: async value => record(name + ':fill', value),
    waitFor: async opts => record(name + ':wait', opts.state),
  });
  return { calls, listeners, url: () => url,
    on: (event, fn) => listeners.set(event, fn), off: event => listeners.delete(event),
    goto: async target => { record('goto', target); url = redirect || target; },
    getByTestId: id => locator('test:' + id),
    getByRole: (role, opts) => locator(role + ':' + opts.name), locator,
    waitForURL: async predicate => { record('navigation'); url = 'http://localhost:3000' + landing; assert.ok(predicate(new URL(url))); },
  };
}

test('uses exact client Firebase variables and role-specific secrets', () => {
  assert.equal(FIREBASE_ENV.length, 7);
  assert.equal(preflight('visibility-a', { ...env, MIGRATION_EMAIL: '', MIGRATION_PASSWORD: '' }).ready, true);
  assert.equal(preflight('ed', { ...env, QA_PASSWORD: '', MIGRATION_EMAIL: '' }).ready, true);
  assert.deepEqual(preflight('inspector', { ...env, MIGRATION_EMAIL: '' }).missing, ['MIGRATION_EMAIL']);
  const missing = preflight('ag', { ...env, REACT_APP_API_KEY: '', REACT_APP_FIREBASE_API_KEY: 'wrong-name' });
  assert.deepEqual(missing.missing, ['REACT_APP_API_KEY']);
  assert.ok(!JSON.stringify(missing).includes('fixture'));
});
test('all documented aliases accepted, arbitrary accounts rejected', () => {
  for (const account of QA_ACCOUNTS) assert.equal(preflight(account, env).ready, true);
  assert.throws(() => preflight('someone@example.com', env), /Unknown QA account/);
});
test('opens collapsed email form and uses scoped submit, not a second button', async () => {
  const page = fakePage({ expanded: false, selected: false });
  assert.deepEqual(await loginQa(page, 'visibility-b', { env }), { account: 'visibility-b', landingPath: '/matching' });
  assert.ok(page.calls.some(c => c[0] === 'test:login-language:select' && c[1] === 'uk'));
  assert.ok(page.calls.some(c => c[0] === 'tab:Увійти:click'));
  assert.ok(page.calls.some(c => c[0] === 'test:login-email-toggle:click'));
  assert.ok(page.calls.some(c => c[0] === '#login-email-form button:Увійти:click'));
  assert.ok(page.calls.some(c => c[0] === '#login-email-form input[name="email"]:fill' && c[1] === 'knowme.qa.10191547.b@example.com'));
  assert.ok(page.calls.some(c => c[0] === 'input[name="password"]:wait' && c[1] === 'detached'));
  assert.equal(page.listeners.size, 0);
});
test('does not toggle an open form; derives role password exactly and accepts other landing routes', async () => {
  const page = fakePage({ landing: '/my-profile' });
  await loginQa(page, 'ip', { env });
  assert.ok(!page.calls.some(c => c[0] === 'test:login-email-toggle:click'));
  const expected = 'Km' + createHash('sha256').update(env.MIGRATION_PASSWORD + '|km-qa-ip@example.com').digest('hex').slice(0, 14) + '!';
  assert.ok(page.calls.some(c => c[0] === '#login-email-form input[name="password"]:fill' && c[1] === expected));
});
test('missing secrets or reused page stop before navigation; foreign redirect stops before filling', async () => {
  const page = fakePage();
  await assert.rejects(loginQa(page, 'ed', { env: {} }), /QA preflight blocked/);
  assert.equal(page.calls.length, 0);
  await assert.rejects(loginQa(fakePage({ initial: 'http://localhost:3000/matching' }), 'ed', { env }), /fresh/);
  const foreign = fakePage({ redirect: 'https://example.invalid/login' });
  await assert.rejects(loginQa(foreign, 'ed', { env }), /navigate to local/);
  assert.ok(!foreign.calls.some(c => c[0].endsWith(':fill')));
});
test('login failure reports bounded stage without leaking raw credential-bearing errors', async () => {
  const page = fakePage({ failStep: 'navigation' });
  await assert.rejects(loginQa(page, 'visibility-a', { env }), err => {
    assert.match(err.message, /timeout.*authenticated navigation/);
    assert.ok(!err.message.includes(env.QA_PASSWORD));
    assert.equal(err.cause, undefined);
    return true;
  });
  assert.equal(page.listeners.size, 0);
  assert.equal(page.calls.filter(c => c[0] === '#login-email-form button:Увійти:click').length, 1);
});
