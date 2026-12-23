import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { validateConfig, configWarnings, looksLikeSecretName } from './validate-config.mjs';
import { exampleConfig } from '../config.test-helper.mjs';

const VALIDATE = fileURLToPath(new URL('./validate.mjs', import.meta.url));
const exampleUrl = new URL('../../schema/a11y.config.example.json', import.meta.url);
const REAL = 'a'.repeat(40); // the example files hold an all-zero placeholder, which validate rejects
const withCommit = (c) => ({ ...c, kit: { commit: REAL } });
const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `expected "${text}" in:\n${errors.join('\n')}`);

test('the example config is valid', () => {
  assert.deepEqual(validateConfig(exampleConfig()), []);
});

test('missing required field is reported', () => {
  const c = exampleConfig(); delete c.markets;
  has(validateConfig(c), 'markets');
});

test('kit.commit must be a full sha, and is required', () => {
  const c = exampleConfig(); c.kit.commit = 'abc123';
  has(validateConfig(c), '/kit/commit');
  const d = exampleConfig(); delete d.kit;
  has(validateConfig(d), 'kit.commit is missing: add it with');
  has(validateConfig(d), 'skills-lock.json');
  has(validateConfig(d), 'git ls-remote https://github.com/premium-minds/a11y HEAD');
  assert.ok(!validateConfig(d).join('\n').includes('npx'), 'no unpinned npx command in the message');
});

test('an all-zero kit.commit (the example placeholder) is rejected', () => {
  const c = JSON.parse(readFileSync(exampleUrl, 'utf8'));
  has(validateConfig(c), 'replace the placeholder');
  has(validateConfig(c), 'skills-lock.json');
  assert.ok(!validateConfig(c).join('\n').includes('npx'), 'no unpinned npx command in the message');
});

test('unknown field is rejected', () => {
  const c = exampleConfig(); c.password = 'x';
  has(validateConfig(c), 'password');
});

test('bad enum is rejected', () => {
  const c = exampleConfig(); c.flows[0].priority = 'urgent';
  has(validateConfig(c), '/flows/0/priority');
});

test('a step with an unknown action is rejected', () => {
  const c = exampleConfig(); c.flows[0].steps.push({ hover: { text: 'x' } });
  assert.ok(validateConfig(c).length > 0);
});

test('fill needs value or valueEnv, not both', () => {
  const c = exampleConfig();
  c.flows[0].steps[2] = { fill: { label: 'Email' } };
  assert.ok(validateConfig(c).length > 0);
  c.flows[0].steps[2] = { fill: { label: 'Email' }, value: 'a', valueEnv: 'A11Y_USER' };
  assert.ok(validateConfig(c).length > 0);
});

test('env names must look like env names (no secrets inline)', () => {
  const c = exampleConfig(); c.flows[0].steps[3].valueEnv = 'hunter2 secret';
  has(validateConfig(c), 'valueEnv');
});

test('duplicate flow ids are reported', () => {
  const c = exampleConfig(); c.flows[1].id = c.flows[0].id;
  has(validateConfig(c), 'duplicate flow id');
});

test('a flow without a scan is reported', () => {
  const c = exampleConfig(); c.flows[1].steps = c.flows[1].steps.filter((s) => !('scan' in s));
  has(validateConfig(c), 'no scan');
});

test('target below the EU minimum is reported', () => {
  const c = exampleConfig(); c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'working floor for market EU');
  c.target = { wcag: '2.1', level: 'A' };
  has(validateConfig(c), 'working floor for market EU');
});

test('WCAG 2.1 AA meets the EU minimum', () => {
  const c = exampleConfig(); c.target = { wcag: '2.1', level: 'AA' };
  assert.deepEqual(validateConfig(c), []);
});

test('CLI exits 1 with readable errors on a bad file, 0 on the example', () => {
  const script = VALIDATE;
  const file = join(mkdtempSync(join(tmpdir(), 'a11y-vc-')), 'a11y.config.json');
  writeFileSync(file, JSON.stringify(exampleConfig()));
  const ok = spawnSync('node', [script, file], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  const zeros = spawnSync('node', [script, fileURLToPath(exampleUrl)], { encoding: 'utf8' });
  assert.equal(zeros.status, 1);
  assert.match(zeros.stderr, /replace the placeholder/);
  const bad = spawnSync('node', [script, fileURLToPath(new URL('./validate-config.test.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Cannot read/);
});

const light = () => withCommit(JSON.parse(readFileSync(new URL('../../schema/a11y.config.light.example.json', import.meta.url), 'utf8')));

test('the Light example is valid and needs no markets, flows or stack.app', () => {
  assert.deepEqual(validateConfig(light()), []);
});

test('Full needs markets, flows and stack.app; Middle needs flows and stack.app but not markets', () => {
  const c = exampleConfig(); delete c.markets;
  has(validateConfig(c), 'markets');
  const m = exampleConfig(); m.triage = { ...m.triage, audience: ['business'], track: 'middle' }; delete m.markets;
  assert.deepEqual(validateConfig(m), []);
  delete m.flows;
  has(validateConfig(m), 'flows');
  const l = exampleConfig(); l.triage = { ...l.triage, audience: ['staff'], track: 'full' }; delete l.stack.app;
  has(validateConfig(l), 'app');
});

test('removed fields are rejected: pr, flows[].auth, triage.euConsumers', () => {
  const a = exampleConfig(); a.pr = { maxLines: 600 }; has(validateConfig(a), 'pr');
  const b = exampleConfig(); b.flows[0].auth = { userEnv: 'A', passwordEnv: 'B' }; has(validateConfig(b), 'auth');
  const c = exampleConfig(); c.triage.euConsumers = true; has(validateConfig(c), 'euConsumers');
});

test('HU counts as an EU member', () => {
  const c = exampleConfig(); c.markets = ['HU']; c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'market HU');
});

test('the floor message is not worded as legal', () => {
  const c = exampleConfig(); c.target = { wcag: '2.0', level: 'AA' };
  const msg = validateConfig(c).join('\n');
  assert.match(msg, /working floor: WCAG 2\.1 AA|working floor for market EU: WCAG 2\.1 AA/);
  assert.match(msg, /EN 301 549 v3\.2\.1/);
  assert.doesNotMatch(msg, /legal|requires/i);
});

test('EU member codes imply the EU minimum', () => {
  const c = exampleConfig(); c.markets = ['PT']; c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'market PT');
});

test('the track may be stronger than the triage says', () => {
  const s = exampleConfig(); s.triage = { ...s.triage, audience: ['staff'], track: 'full' };
  assert.deepEqual(validateConfig(s), []);
});

test('a weaker track than computed needs triage.override {by, reason, on}', () => {
  const c = light(); c.triage = { ...c.triage, audience: ['public'], track: 'light' };
  has(validateConfig(c), 'triage.override');
  c.triage.override = { by: 'Ana', reason: 'Pilot with 5 users, public launch is next year', on: '2026-11-25' };
  assert.deepEqual(validateConfig(c), []);
});

test('override must not carry a track: the track in use is triage.track', () => {
  const c = light(); c.triage = { ...c.triage, audience: ['public'], track: 'light',
    override: { track: 'light', by: 'Ana', reason: 'x', on: '2026-11-25' } };
  has(validateConfig(c), 'track');
});

test('override needs by, reason and on', () => {
  for (const missing of ['by', 'reason', 'on']) {
    const c = light(); c.triage = { ...c.triage, audience: ['public'], track: 'light',
      override: { by: 'Ana', reason: 'x', on: '2026-11-25' } };
    delete c.triage.override[missing];
    assert.ok(validateConfig(c).length > 0, missing);
  }
});

test('an override that is not needed (track not weaker) is accepted', () => {
  const c = exampleConfig(); c.triage.override = { by: 'Ana', reason: 'x', on: '2026-11-25' };
  assert.deepEqual(validateConfig(c), []);
});

test('a public body can never go weaker, with or without override', () => {
  const c = light(); c.triage = { ...c.triage, operator: 'public-body', track: 'light' };
  has(validateConfig(c), 'public body');
  c.triage.override = { by: 'Ana', reason: 'x', on: '2026-11-25' };
  has(validateConfig(c), 'public body');
});

test('the computed track is recomputed, not stored: markets and audience decide it', () => {
  const c = exampleConfig(); c.triage = { ...c.triage, audience: ['business'], track: 'light' };
  has(validateConfig(c), 'triage.override');
});

test('stack.lint.command that does not mention stack.lint.config is a warning, not an error', () => {
  const c = exampleConfig();
  assert.deepEqual(validateConfig(c), []);
  assert.deepEqual(configWarnings(c), []);
  c.stack.lint.command = 'npx eslint -f json -o .a11y/eslint-report.json .';
  assert.deepEqual(validateConfig(c), []);
  assert.match(configWarnings(c).join('\n'), /stack\/lint\/command.*eslint\.a11y\.config\.mjs/);
});

test('no lint config or command -> no warning', () => {
  const c = exampleConfig(); delete c.stack.lint.config; delete c.stack.lint.command;
  assert.deepEqual(configWarnings(c), []);
});

test('the examples set stack.lint.config to the gate-only config', () => {
  assert.equal(exampleConfig().stack.lint.config, 'eslint.a11y.config.mjs');
  assert.equal(light().stack.lint.config, 'eslint.a11y.config.mjs');
});

test('CLI prints warnings and still exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-cfg-'));
  const c = exampleConfig(); c.stack.lint.command = 'npx eslint .';
  const f = join(dir, 'a11y.config.json'); writeFileSync(f, JSON.stringify(c));
  const r = spawnSync('node', [VALIDATE, f], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr + r.stdout, /warning/i);
});

test('stack.app.setup is a list of strings; gate.lightOnPhp is walk | pest | none', () => {
  const c = exampleConfig();
  c.stack.app.setup = ['composer install', 'cp .env.example .env'];
  c.gate.lightOnPhp = 'pest';
  assert.deepEqual(validateConfig(c), []);
  c.stack.app.setup = 'composer install';
  assert.ok(validateConfig(c).length > 0);
  c.stack.app.setup = ['composer install'];
  c.gate.lightOnPhp = 'maybe';
  has(validateConfig(c), 'lightOnPhp');
});

test('flows[].after must name an existing flow', () => {
  const c = exampleConfig(); c.flows[1].after = 'nope';
  has(validateConfig(c), '/flows/1/after');
});

test('flows[].after cycles are reported', () => {
  const c = exampleConfig(); c.flows[0].after = 'update-profile'; c.flows[1].after = 'sign-in';
  has(validateConfig(c), 'cycle');
  const d = exampleConfig(); d.flows[0].after = 'sign-in';
  has(validateConfig(d), 'cycle');
});

test('widths on flows and steps, stack.lint tools', () => {
  const c = exampleConfig(); c.flows[0].widths = [1280]; c.flows[0].steps[1].widths = [320];
  assert.deepEqual(validateConfig(c), []);
  c.stack.lint.tool = 'html-validate';
  assert.deepEqual(validateConfig(c), []);
  c.stack.lint.tool = 'stylelint';
  assert.ok(validateConfig(c).length > 0);
});

test('locator nth is accepted', () => {
  const c = exampleConfig(); c.flows[0].steps[4] = { click: { role: 'button', name: 'Sign in', nth: 0 } };
  assert.deepEqual(validateConfig(c), []);
});

test('people.contact, replyTime and reviewInterval accept strings', () => {
  const c = exampleConfig();
  Object.assign(c.people, { contact: 'a11y@example.com', replyTime: '5 working days', reviewInterval: '12 months' });
  assert.deepEqual(validateConfig(c), []);
});

test('people.contact, replyTime and reviewInterval reject non-strings', () => {
  for (const key of ['contact', 'replyTime', 'reviewInterval']) {
    const c = exampleConfig(); c.people[key] = 5;
    has(validateConfig(c), `/people/${key}`);
  }
});

test('locators accept exact; stack.app accepts errorText', () => {
  const c = exampleConfig();
  c.flows[0].steps[2] = { fill: { label: 'Password', exact: true }, value: 'a' };
  c.stack.app.errorText = ['Problem connecting to server'];
  assert.deepEqual(validateConfig(c), []);
  c.stack.app.errorText = [];
  assert.ok(validateConfig(c).length > 0);
});

test('mockBackend accepts env, ready and states; rejects unknown state fields', () => {
  const c = exampleConfig();
  c.stack.mockBackend = { start: 'npm run mock', env: { BACKEND_URL: 'http://localhost:8081/api' }, ready: 'http://localhost:8081/health', states: { subscribed: { start: 'npm run mock -- --state subscribed', env: { MOCK_STATE: 'subscribed' }, notes: 'x' }, none: {} } };
  assert.deepEqual(validateConfig(c), []);
  c.stack.mockBackend.states.none = { port: 1 };
  assert.ok(validateConfig(c).length > 0);
});

test('a flow data.state missing from mockBackend.states is a warning', () => {
  const c = exampleConfig();
  c.stack.mockBackend = { start: 'npm run mock', states: { none: {} } };
  c.flows[0].data = { state: 'subscribed' };
  assert.match(configWarnings(c).join('\n'), /subscribed.*mockBackend\.states/);
  c.stack.mockBackend.states.subscribed = {};
  for (const f of c.flows) if (f.data?.state) c.stack.mockBackend.states[f.data.state] = {};
  assert.deepEqual(configWarnings(c), []);
});

test('a flow data.state with no mockBackend, or no states, is a warning', () => {
  const c = exampleConfig();
  c.flows[0].data = { state: 'subscribed' };
  delete c.stack.mockBackend;
  assert.match(configWarnings(c).join('\n'), /subscribed.*no stack\.mockBackend;/);
  c.stack.mockBackend = { start: 'npm run mock' };
  assert.match(configWarnings(c).join('\n'), /subscribed.*mockBackend\.states/);
});

test('goto takes expectStatus (a status number); other steps do not', () => {
  const c = exampleConfig();
  c.flows[0].steps[0] = { goto: '/nope', expectStatus: 404 };
  assert.deepEqual(validateConfig(c), []);
  c.flows[0].steps[0] = { goto: '/nope', expectStatus: '404' };
  assert.notDeepEqual(validateConfig(c), []);
  c.flows[0].steps[0] = { press: 'Enter', expectStatus: 404 };
  assert.notDeepEqual(validateConfig(c), []);
});

test('check and uncheck take a locator; select needs a locator and a non-empty option', () => {
  const c = exampleConfig();
  for (const step of [{ check: { label: 'I agree' } }, { uncheck: { role: 'checkbox', name: 'News', nth: 1 } }, { select: { label: 'Country' }, option: 'Portugal' }]) {
    c.flows[0].steps[0] = step;
    assert.deepEqual(validateConfig(c), [], JSON.stringify(step));
  }
  for (const step of [{ select: { label: 'Country' } }, { select: { label: 'Country' }, option: '' }, { check: { label: 'A' }, option: 'x' }, { check: { exact: true } }, { option: 'x' }]) {
    c.flows[0].steps[0] = step;
    assert.notDeepEqual(validateConfig(c), [], JSON.stringify(step));
  }
});

test('a step may carry a todo note', () => {
  const c = exampleConfig(); c.flows[0].steps[0].todo = 'confirm the heading name';
  assert.deepEqual(validateConfig(c), []);
});

test('an ariaSnapshot step is valid; a duplicate name in a flow or an unsafe name is reported', () => {
  const c = exampleConfig();
  c.flows[0].steps.splice(1, 0, { ariaSnapshot: { role: 'navigation', name: 'Main' }, name: 'main-nav' });
  assert.deepEqual(validateConfig(c), []);
  c.flows[0].steps.splice(1, 0, { ariaSnapshot: { role: 'banner' }, name: 'main-nav' });
  has(validateConfig(c), 'duplicate ariaSnapshot name');
  c.flows[0].steps[1].name = 'Bad Name/..';
  assert.ok(validateConfig(c).length > 0);
  c.flows[0].steps[1].name = 'nav-320';
  has(validateConfig(c), 'ends in -<digits>');
});

test('stack.clock: a good config passes; a missing field, an extra key, a bad time or zone is reported', () => {
  const withClock = (clock) => { const c = exampleConfig(); c.stack.clock = clock; return c; };
  assert.deepEqual(validateConfig(withClock({ time: '2026-12-02T10:00:00', timeZone: 'Europe/Lisbon' })), []);
  has(validateConfig(withClock({ time: '2026-12-02T10:00:00' })), 'timeZone');
  has(validateConfig(withClock({ timeZone: 'Europe/Lisbon' })), 'time');
  has(validateConfig(withClock({ time: '2026-12-02T10:00:00', timeZone: 'Europe/Lisbon', freeze: true })), 'freeze');
  has(validateConfig(withClock({ time: '2026-12-02 10:00', timeZone: 'Europe/Lisbon' })), '/stack/clock/time');
  has(validateConfig(withClock({ time: '2026-12-02T10:00:00+01:00', timeZone: 'Europe/Lisbon' })), '/stack/clock/time');
  has(validateConfig(withClock({ time: '2026-12-02T10:00:00', timeZone: 'Mars/Olympus' })), '/stack/clock: timeZone "Mars/Olympus"');
  has(validateConfig(withClock({ time: '2026-02-30T10:00:00', timeZone: 'UTC' })), '/stack/clock: time "2026-02-30T10:00:00"');
  has(validateConfig(withClock({ time: '2026-12-02T10:00:00', timeZone: '+01:00' })), '/stack/clock: timeZone "+01:00"');
  has(validateConfig(withClock({ time: '2026-03-29T01:30:00', timeZone: 'Europe/Lisbon' })), '/stack/clock: 2026-03-29T01:30:00 does not exist in Europe/Lisbon');
});

test('a lint tool without a command gives the specific error, not "must match then schema"', () => {
  const c = exampleConfig(); c.stack.lint = { tool: 'eslint' };
  const errors = validateConfig(c);
  assert.ok(errors.length > 0);
  assert.ok(!errors.some((e) => e.includes('must match "then" schema')));
});

test('kit.source: optional; accepts the git forms npm can pin, rejects the rest', () => {
  const withSource = (source) => ({ ...exampleConfig(), kit: { commit: REAL, ...(source === undefined ? {} : { source }) } });
  for (const ok of ['github:someone/a11y', 'git+ssh://git@git.example.com/team/a11y.git', 'git+ssh://git@git.example.com:2222/team/a11y.git', 'git+https://git.example.com/team/a11y.git'])
    assert.deepEqual(validateConfig(withSource(ok)), [], ok);
  assert.deepEqual(validateConfig(withSource(undefined)), []);
  for (const bad of ['https://git.example.com/team/a11y.tgz', 'someone/a11y', 'a11y', './a11y', '/tmp/a11y', 'file:../a11y', 'git+https://git.example.com/team/a11y.git#' + REAL, 'github:someone/a11y#main',
    'github:someone/a11y x', 'github:someone/a11y;rm', 'git+https://git.example.com/a11y.git && id', 'git+ssh://git.example.com/team/a11y.git', 'github:someone/a11y$(id)', 'github:someone/a11y`id`', 'github:someone/a11y\n', '', '--upload-pack=x', '-oProxyCommand=x', 'git+ssh://-oProxyCommand=x@git.example.com/a11y.git', 'git+https://git.example.com/../a11y.git'])
    has(validateConfig(withSource(bad)), '/kit/source');
});

test('stack.metaFramework accepts next, nuxt, sveltekit and react-router and rejects anything else', () => {
  for (const v of ['next', 'nuxt', 'sveltekit', 'react-router']) {
    const c = exampleConfig(); c.stack.metaFramework = v;
    assert.deepEqual(validateConfig(c), [], v);
  }
  const c = exampleConfig(); c.stack.metaFramework = 'remix';
  has(validateConfig(c), '/stack/metaFramework');
});

test('stack.app.env and secretEnv: accepted shapes, rejected shapes', () => {
  const ok = exampleConfig(); Object.assign(ok.stack.app, { env: { MAIL_MOCK: 'true', SMTP_HOST: '' }, secretEnv: ['CAPTCHA_SECRET'] });
  assert.deepEqual(validateConfig(ok), []);
  const bad = (patch) => { const c = exampleConfig(); Object.assign(c.stack.app, patch); return validateConfig(c); };
  has(bad({ env: { A: 1 } }), '/stack/app/env/A');
  has(bad({ env: [] }), '/stack/app/env');
  has(bad({ env: { 'not a name': 'x' } }), '/stack/app/env');
  has(bad({ env: { lower: 'x' } }), '/stack/app/env');
  has(bad({ secretEnv: ['A', 'A'] }), '/stack/app/secretEnv');
  has(bad({ secretEnv: [''] }), '/stack/app/secretEnv/0');
  has(bad({ secretEnv: ['not a name'] }), '/stack/app/secretEnv/0');
  has(bad({ secretEnv: 'A' }), '/stack/app/secretEnv');
});

test('looksLikeSecretName: a token of the name ends in KEY, SECRET, TOKEN, PASS, PASSWORD or PWD', () => {
  const table = [
    ['CAPTCHA_SECRET_KEY', true], ['API_TOKEN', true], ['DB_PASSWORD', true], ['SMTP_PASS', true], ['DB_PWD', true],
    ['APIKEY', true], ['DBPASS', true], ['SECRETKEY', true], ['api-key', true], ['apiKey', true], ['authToken', true], ['db_pass', true],
    ['MAIL_MOCK', false], ['SMTP_HOST', false], ['KEYBOARD_LAYOUT', false], ['PASSENGER_COUNT', false], ['PASSPORT_URL', false], ['TOKENIZER_MODE', false],
    ['BYPASS_CACHE', true], // known warning: the token BYPASS ends with PASS
    ['MONKEY', true], // known warning: ends with KEY
  ];
  for (const [name, expected] of table) assert.equal(looksLikeSecretName(name), expected, name);
});

test('stack.app.env: a secret-looking name with a value warns; an empty value does not; a name also in secretEnv warns', () => {
  const warn = (app) => { const c = exampleConfig(); Object.assign(c.stack.app, app); return configWarnings(c).join('\n'); };
  for (const name of ['CAPTCHA_SECRET_KEY', 'API_TOKEN', 'DB_PASSWORD', 'SMTP_PASS']) {
    assert.match(warn({ env: { [name]: 'x' } }), new RegExp(`/stack/app/env/${name}: looks like a secret; values here are committed: move it to stack.app.secretEnv and set it from the CI's secrets, or list it in stack.app.publicEnv if the value is public on purpose`));
  }
  assert.equal(warn({ env: { CAPTCHA_SECRET_KEY: '', MAIL_MOCK: 'true' } }), '');
  assert.match(warn({ env: { A: '1' }, secretEnv: ['A'] }), /\/stack\/app\/env\/A: also in stack\.app\.secretEnv; keep it in one place/);
});

test('stack.app.publicEnv: framework-public prefixes and listed names do not warn; misuse warns; the schema checks names', () => {
  const warn = (app) => { const c = exampleConfig(); Object.assign(c.stack.app, app); return configWarnings(c); };
  assert.deepEqual(warn({ env: { NEXT_PUBLIC_RECAPTCHA_PUBLIC_KEY: 'k', VITE_API_KEY: 'k', EXPO_PUBLIC_TOKEN: 't', RECAPTCHA_SECRET_KEY: 'k' }, publicEnv: ['RECAPTCHA_SECRET_KEY'] }), []);
  assert.match(warn({ env: { RECAPTCHA_SECRET_KEY: 'k' } }).join('\n'), /: looks like a secret; values here are committed: move it to stack\.app\.secretEnv and set it from the CI's secrets, or list it in stack\.app\.publicEnv if the value is public on purpose/);
  assert.equal(warn({ env: { Next_Public_KEY: 'k' } }).length, 1, 'prefix is case-sensitive');
  assert.match(warn({ env: { A: '1' }, publicEnv: ['B'] }).join('\n'), /\/stack\/app\/publicEnv\/0: "B" is not in stack\.app\.env/);
  assert.match(warn({ env: { A: '1' }, publicEnv: ['A'], secretEnv: ['A'] }).join('\n'), /\/stack\/app\/publicEnv\/0: "A" is also in stack\.app\.secretEnv/);
  const bad = (patch) => { const c = exampleConfig(); Object.assign(c.stack.app, patch); return validateConfig(c); };
  has(bad({ publicEnv: ['A', 'A'] }), '/stack/app/publicEnv');
  has(bad({ publicEnv: ['not a name'] }), '/stack/app/publicEnv/0');
  has(bad({ publicEnv: 'A' }), '/stack/app/publicEnv');
});

test('PUBLIC_ prefix is public only for SvelteKit', () => {
  const warn = (metaFramework) => { const c = exampleConfig(); c.stack.metaFramework = metaFramework; c.stack.app.env = { PUBLIC_API_KEY: 'k' }; return configWarnings(c); };
  assert.deepEqual(warn('sveltekit'), []);
  assert.equal(warn('next').length, 1);
  assert.equal(warn(undefined).length, 1);
});

test('locales: the schema accepts a good table and rejects a bad one', () => {
  const c = exampleConfig();
  c.locales = { pt: { pathPrefix: '/pt', cookie: { name: 'lang', value: 'pt' }, acceptLanguage: 'pt-PT', text: { Reject: 'Rejeitar' } }, 'pt-BR': { acceptLanguage: 'pt-BR' } };
  c.flows[0].locales = ['pt', 'pt-BR'];
  assert.deepEqual(validateConfig(c), []);
  for (const bad of [{}, { pathPrefix: 'pt' }, { cookie: { name: 'a' } }, { text: { a: 'b' } }, { pathPrefix: '/pt', extra: 1 }, { pathPrefix: '/pt', text: { a: 1 } }]) {
    const d = exampleConfig(); d.locales = { pt: bad };
    assert.notDeepEqual(validateConfig(d), [], JSON.stringify(bad));
  }
  const e = exampleConfig(); e.locales = { 'Not A Tag': { pathPrefix: '/x' } };
  assert.notDeepEqual(validateConfig(e), []);
  const f = exampleConfig(); f.locales = { pt: { pathPrefix: '/pt' } }; f.flows[0].locales = ['pt', 'pt'];
  assert.notDeepEqual(validateConfig(f), []);
});

test('locales: a flow listing an unknown locale is a config error naming the flow', () => {
  const c = exampleConfig(); c.flows[0].locales = ['pt'];
  assert.match(validateConfig(c).join('\n'), new RegExp(`/flows/0/locales/0: flow "${c.flows[0].id}" lists locale "pt", which is not in locales`));
});

test('locales: warnings for a text key no listing flow uses and for a locale nobody lists', () => {
  const c = exampleConfig();
  c.flows[0].steps = [{ goto: '/' }, { click: { role: 'button', name: 'Reject' } }, { scan: 'home' }];
  c.locales = { pt: { pathPrefix: '/pt', text: { Reject: 'Rejeitar', Unused: 'Nada' } }, nl: { pathPrefix: '/nl' } };
  c.flows[0].locales = ['pt'];
  assert.deepEqual(validateConfig(c), []);
  assert.deepEqual(configWarnings(c).filter((w) => w.startsWith('/locales')), [
    '/locales/pt/text/Unused: not used by any flow that lists "pt"',
    '/locales/nl: not listed by any flow',
  ]);
});

test('locales: pathPrefix is path segments only; two tags that differ only in case are an error', () => {
  for (const bad of ['/', '/pt//x', '/pt?x', '/pt#x', '/pt x', '//pt']) {
    const c = exampleConfig(); c.locales = { pt: { pathPrefix: bad } };
    assert.notDeepEqual(validateConfig(c), [], bad);
  }
  for (const good of ['/pt', '/pt/', '/a/b', '/pt-BR']) {
    const c = exampleConfig(); c.locales = { pt: { pathPrefix: good } };
    assert.deepEqual(validateConfig(c), [], good);
  }
  const c = exampleConfig(); c.locales = { 'pt-br': { pathPrefix: '/a' }, 'pt-BR': { pathPrefix: '/b' } };
  assert.match(validateConfig(c).join('\n'), /\/locales: "pt-br" and "pt-BR" differ only in case/);
});

test('docs.findingsFiles and tracker: valid with both, valid without', () => {
  const c = exampleConfig(); c.docs = { ...c.docs, findingsFiles: true }; c.tracker = { kind: 'github', project: 'owner/repo' };
  assert.deepEqual(validateConfig(c), []);
  const d = exampleConfig(); delete d.tracker; delete d.docs?.findingsFiles;
  assert.deepEqual(validateConfig(d), []);
});

test('docs.findingsFiles and tracker: wrong types and shapes are rejected with the field named', () => {
  const a = exampleConfig(); a.docs = { ...a.docs, findingsFiles: 'yes' };
  has(validateConfig(a), '/docs/findingsFiles');
  const b = exampleConfig(); b.tracker = { kind: 'trello', project: 'x' };
  has(validateConfig(b), '/tracker/kind');
  const c = exampleConfig(); c.tracker = { kind: 'jira', project: '' };
  has(validateConfig(c), '/tracker/project');
  const d = exampleConfig(); d.tracker = { kind: 'jira' };
  has(validateConfig(d), '/tracker');
  const e = exampleConfig(); e.tracker = { kind: 'other', project: 'x', token: 'y' };
  has(validateConfig(e), 'token');
});

test('docs.statementRequired: a boolean, or absent; anything else is rejected with the field named', () => {
  const a = exampleConfig(); a.docs = { ...a.docs, statementRequired: true };
  assert.deepEqual(validateConfig(a), []);
  const b = exampleConfig(); b.docs = { ...b.docs, statementRequired: 'yes' };
  has(validateConfig(b), '/docs/statementRequired');
  assert.equal(validateConfig(exampleConfig()).length, 0);
});

test('docs.statementInRepo: a boolean; false needs docs.statement on Full, and on Middle when statementRequired is true', () => {
  const cfg = (track, docs) => { const c = exampleConfig(); c.triage.track = track; c.triage.override = c.triage.override ?? { by: 'x', reason: 'y', on: '2026-01-01' }; c.docs = { ...c.docs, ...docs }; return c; };
  const bad = exampleConfig(); bad.docs = { ...bad.docs, statementInRepo: 'no' };
  has(validateConfig(bad), '/docs/statementInRepo');
  has(validateConfig(cfg('full', { statementInRepo: false, statement: '' })), '/docs/statement');
  has(validateConfig(cfg('full', { statementInRepo: false, statement: '   ' })), '/docs/statement');
  has(validateConfig(cfg('middle', { statementInRepo: false, statement: '', statementRequired: true })), '/docs/statement');
  assert.deepEqual(validateConfig(cfg('full', { statementInRepo: false, statement: 'https://example.com/accessibility' })), []);
  assert.deepEqual(validateConfig(cfg('full', { statementInRepo: false, statement: 'PROJ-123' })), []);
  assert.deepEqual(validateConfig(cfg('middle', { statementInRepo: false, statement: '' })), []);
  assert.deepEqual(validateConfig(cfg('middle', { statementInRepo: false, statement: '', statementRequired: false })), []);
  assert.deepEqual(validateConfig(cfg('light', { statementInRepo: false, statement: '' })), []);
});

const validateCli = (...args) => spawnSync('node', [VALIDATE, ...args], { encoding: 'utf8' });
const writeValid = () => {
  const f = join(mkdtempSync(join(tmpdir(), 'a11y-cfg-')), 'a11y.config.json');
  writeFileSync(f, JSON.stringify(exampleConfig()));
  return f;
};

test('validate --config <path> checks that file, like the positional path', () => {
  const f = writeValid();
  const r = validateCli('--config', f);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /is valid/);
  assert.equal(validateCli('--config=' + f).status, 0);
});

test('validate --config with a missing file exits 1 naming that file, not the flag', () => {
  const r = validateCli('--config', '/nonexistent/a11y.config.json');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nonexistent\/a11y\.config\.json/);
  assert.ok(!r.stderr.includes('--config'));
});

test('validate with an unknown option exits 2 with "unknown option" and the usage line', () => {
  const r = validateCli('--bogus');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option/i);
  assert.match(r.stderr, /usage: a11y validate/i);
  assert.ok(!r.stderr.includes('ENOENT'));
});

test('validate with both a path and --config exits 2 asking for one', () => {
  const f = writeValid();
  const r = validateCli(f, '--config', f);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /either a path or --config, not both/);
});

test('validate --config with an empty value or no value exits 2 with the usage line', () => {
  for (const args of [['--config='], ['--config', ''], ['--config']]) {
    const r = validateCli(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /a11y validate: --config needs a path/, args.join(' '));
    assert.match(r.stderr, /usage: a11y validate/i);
  }
});

test('validate with two paths exits 2 with "give one path"', () => {
  const r = validateCli('a.json', 'b.json');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /give one path/);
  assert.ok(!r.stderr.includes('not both'));
});

test('validate with no arguments reads ./a11y.config.json', () => {
  const f = writeValid();
  const r = spawnSync('node', [VALIDATE], { encoding: 'utf8', cwd: dirname(f) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /a11y\.config\.json is valid/);
});

test('validate reads a path after `--` even if it starts with a dash', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-cfg-'));
  writeFileSync(join(dir, '-file.json'), JSON.stringify(exampleConfig()));
  const r = spawnSync('node', [VALIDATE, '--', '-file.json'], { encoding: 'utf8', cwd: dir });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /-file\.json is valid/);
});
