import test from 'node:test';
import assert from 'node:assert/strict';
import { afterChain } from './flows.mjs';

const byId = (...flows) => new Map(flows.map((f) => [f.id, f]));

test('afterChain lists a flow and its setups, nearest first', () => {
  const m = byId({ id: 'a' }, { id: 'b', after: 'a' }, { id: 'c', after: 'b' });
  assert.deepEqual(afterChain('c', m), ['c', 'b', 'a']);
  assert.deepEqual(afterChain('a', m), ['a']);
});

test('afterChain throws on an unknown setup flow and on a cycle', () => {
  assert.throws(() => afterChain('x', byId({ id: 'x', after: 'nope' })), (e) => e.code === 'unknown' && /after "nope"/.test(e.message));
  assert.throws(() => afterChain('p', byId({ id: 'p', after: 'q' }, { id: 'q', after: 'p' })), (e) => e.code === 'cycle' && /p -> q -> p/.test(e.message));
});

import { localizedFlows, localeContext, translateStep, prefixPath, usedTexts, unknownLocales } from './flows.mjs';
import { LOCATOR_ACTIONS, LOCATOR_TEXT_KEYS, locatorOf } from './walk/steps.mjs';

const pt = { pathPrefix: '/pt', cookie: { name: 'lang', value: 'pt' }, acceptLanguage: 'pt-PT,pt;q=0.9', text: { Reject: 'Rejeitar', Contacts: 'Contactos' } };

test('prefixPath puts the prefix before a relative path and leaves absolute URLs alone', () => {
  assert.equal(prefixPath('/', '/pt'), '/pt');
  assert.equal(prefixPath('/contacts', '/pt'), '/pt/contacts');
  assert.equal(prefixPath('/contacts', '/pt/'), '/pt/contacts');
  assert.equal(prefixPath('/?a=1', '/pt'), '/pt?a=1');
  assert.equal(prefixPath('/#top', '/pt'), '/pt#top');
  assert.equal(prefixPath('/a/b?x=1#y', '/pt'), '/pt/a/b?x=1#y');
  assert.equal(prefixPath('https://other.test/x', '/pt'), 'https://other.test/x');
  assert.equal(prefixPath('//other.test/x', '/pt'), '//other.test/x');
  assert.equal(prefixPath('/x', undefined), '/x');
  assert.equal(prefixPath('/x', '/'), '/x');
  // already prefixed: left as it is, but only at a path-segment boundary
  assert.equal(prefixPath('/pt', '/pt'), '/pt');
  assert.equal(prefixPath('/pt/contacts', '/pt'), '/pt/contacts');
  assert.equal(prefixPath('/pt?a=1', '/pt'), '/pt?a=1');
  assert.equal(prefixPath('/pt#x', '/pt'), '/pt#x');
  assert.equal(prefixPath('/pto', '/pt'), '/pt/pto');
  assert.equal(prefixPath('/a/b/c', '/a/b'), '/a/b/c');
});

test('translateStep: an exact match is replaced on every locator field, anything else passes through', () => {
  const text = { Reject: 'Rejeitar', Email: 'Correio', Search: 'Pesquisar', Hello: 'Olá' };
  assert.deepEqual(translateStep({ click: { role: 'button', name: 'Reject' } }, text), { click: { role: 'button', name: 'Rejeitar' } });
  assert.deepEqual(translateStep({ fill: { label: 'Email' }, value: 'Email' }, text), { fill: { label: 'Correio' }, value: 'Email' });
  assert.deepEqual(translateStep({ waitFor: { text: 'Hello', exact: true } }, text), { waitFor: { text: 'Olá', exact: true } });
  assert.deepEqual(translateStep({ ariaSnapshot: { role: 'main', name: 'Search' }, name: 'Search' }, text), { ariaSnapshot: { role: 'main', name: 'Pesquisar' }, name: 'Search' });
  assert.deepEqual(translateStep({ click: { role: 'button', name: 'Reject all' } }, text), { click: { role: 'button', name: 'Reject all' } });
  assert.deepEqual(translateStep({ click: { testId: 'Reject' } }, text), { click: { testId: 'Reject' } });
  assert.deepEqual(translateStep({ click: { css: 'Reject' } }, text), { click: { css: 'Reject' } });
  assert.deepEqual(translateStep({ scan: 'Reject' }, text), { scan: 'Reject' });
  assert.deepEqual(translateStep({ press: 'Reject' }, text), { press: 'Reject' });
  assert.deepEqual(translateStep({ click: { role: 'button' } }, text), { click: { role: 'button' } });
  assert.deepEqual(translateStep({ click: { role: 'button', name: 'toString' } }, text), { click: { role: 'button', name: 'toString' } });
});

test('localizedFlows: a flow without locales is as it is; one with locales is walked as it is and once per locale', () => {
  const home = { id: 'home', priority: 'main', locales: ['pt'], steps: [{ goto: '/' }, { click: { role: 'button', name: 'Reject' } }, { goto: '/contacts' }, { scan: 'Reject' }] };
  const other = { id: 'other', priority: 'backlog', steps: [{ goto: '/' }, { scan: 'x' }] };
  const flows = localizedFlows({ flows: [home, other], locales: { pt } });
  assert.deepEqual(flows.map((f) => f.id), ['home', 'home@pt', 'other']);
  assert.equal(flows[0], home);
  assert.equal(flows[2], other);
  const [, run] = flows;
  assert.equal(run.priority, 'main');
  assert.deepEqual(run.steps, [{ goto: '/pt' }, { click: { role: 'button', name: 'Rejeitar' } }, { goto: '/pt/contacts' }, { scan: 'Reject' }]);
  assert.deepEqual(run.locale, { tag: 'pt', cookie: pt.cookie, acceptLanguage: pt.acceptLanguage });
  assert.deepEqual(home.steps[0], { goto: '/' }, 'the original is not changed');
});

test('localizedFlows: setup flows are not translated, a locale with only a cookie leaves paths alone, a flow without a locales table is fine', () => {
  const login = { id: 'login', steps: [{ goto: '/login' }] };
  const app = { id: 'app', after: 'login', locales: ['pt', 'nl'], steps: [{ goto: '/app' }] };
  const flows = localizedFlows({ flows: [login, app], locales: { pt, nl: { cookie: { name: 'l', value: 'nl' } } } });
  assert.deepEqual(flows.map((f) => f.id), ['login', 'app', 'app@pt', 'app@nl']);
  assert.equal(flows[2].after, 'login');
  assert.deepEqual(flows[3].steps, [{ goto: '/app' }]);
  assert.deepEqual(localizedFlows({ flows: [login] }).map((f) => f.id), ['login']);
  assert.deepEqual(localizedFlows({}), []);
});

test('localizedFlows: an unknown locale throws, naming the flow', () => {
  const f = { id: 'home', locales: ['xx'], steps: [] };
  assert.throws(() => localizedFlows({ flows: [f], locales: { pt } }), /Flow "home" lists locale "xx", which is not in locales/);
  assert.throws(() => localizedFlows({ flows: [f] }), /Flow "home" lists locale "xx"/);
});

test('translateStep and usedTexts cover check, uncheck and select, with the option', () => {
  const text = { 'I agree': 'Aceito', Country: 'País', Portugal: 'Portugal (PT)' };
  assert.deepEqual(translateStep({ check: { label: 'I agree' } }, text), { check: { label: 'Aceito' } });
  assert.deepEqual(translateStep({ uncheck: { role: 'checkbox', name: 'I agree' } }, text), { uncheck: { role: 'checkbox', name: 'Aceito' } });
  assert.deepEqual(translateStep({ select: { label: 'Country' }, option: 'Portugal' }, text), { select: { label: 'País' }, option: 'Portugal (PT)' });
  assert.deepEqual(translateStep({ select: { label: 'Country' }, option: 'Spain' }, text), { select: { label: 'País' }, option: 'Spain' }, 'pass-through');
  assert.deepEqual([...usedTexts({ steps: [{ select: { label: 'Country' }, option: 'Portugal' }, { check: { label: 'I agree' } }] })].sort(), ['Country', 'I agree', 'Portugal']);
});

test('localeContext: the Playwright context options and cookies of a localized run', () => {
  const l = { tag: 'pt', cookie: { name: 'lang', value: 'pt' }, acceptLanguage: 'pt-PT,pt;q=0.9' };
  assert.deepEqual(localeContext(l, 'http://x.test'), {
    options: { extraHTTPHeaders: { 'Accept-Language': 'pt-PT,pt;q=0.9' } },
    cookies: [{ name: 'lang', value: 'pt', url: 'http://x.test/' }],
  });
  assert.deepEqual(localeContext({ tag: 'pt', cookie: { name: 'a', value: 'b' } }, 'http://x.test').options, {});
  assert.deepEqual(localeContext(undefined, 'http://x.test'), { options: {}, cookies: [] });
  assert.deepEqual(localeContext({ tag: 'pt', acceptLanguage: 'pt-BR' }, 'http://x.test').options, { locale: 'pt-BR' });
  assert.deepEqual(localeContext({ tag: 'x', acceptLanguage: '*' }, 'http://x.test').options, { extraHTTPHeaders: { 'Accept-Language': '*' } });
});

test('usedTexts lists the strings the steps of a flow match on', () => {
  assert.deepEqual([...usedTexts({ steps: [{ click: { role: 'b', name: 'A' } }, { fill: { label: 'B' }, value: 'C' }, { goto: '/' }] })].sort(), ['A', 'B']);
});

test('localizedFlows: a setup flow that lists the locale is run in its localized form (after becomes <setup>@<tag>), along the chain; one that does not stays plain', () => {
  const base = { id: 'base', steps: [{ goto: '/base' }] };
  const login = { id: 'login', locales: ['pt'], after: 'base', steps: [{ goto: '/login' }, { click: { role: 'button', name: 'Reject' } }] };
  const app = { id: 'app', locales: ['pt', 'nl'], after: 'login', steps: [{ goto: '/app' }] };
  const flows = localizedFlows({ flows: [base, login, app], locales: { pt, nl: { pathPrefix: '/nl' } } });
  const by = Object.fromEntries(flows.map((f) => [f.id, f]));
  assert.equal(by['app@pt'].after, 'login@pt');
  assert.equal(by['login@pt'].after, 'base', 'base does not list pt: the plain one runs in the pt context');
  assert.deepEqual(by['login@pt'].steps[1], { click: { role: 'button', name: 'Rejeitar' } });
  assert.equal(by['app@nl'].after, 'login', 'login does not list nl');
});

test('unknownLocales lists every unknown tag with where it is; localizedFlows throws the first', () => {
  const flows = [{ id: 'a', locales: ['pt', 'xx'], steps: [] }, { id: 'b', locales: ['yy'], steps: [] }];
  assert.deepEqual(unknownLocales({ flows, locales: { pt } }).map((u) => [u.flowIndex, u.index, u.flow, u.tag]), [[0, 1, 'a', 'xx'], [1, 0, 'b', 'yy']]);
  assert.deepEqual(unknownLocales({ flows: [flows[0]], locales: { pt, xx: { pathPrefix: '/x' } } }), []);
  assert.throws(() => localizedFlows({ flows, locales: { pt } }), (e) => e.code === 'unknown' && /Flow "a" lists locale "xx"/.test(e.message));
});

test('steps.mjs owns the locator actions and text keys; locatorOf finds a step\'s locator', () => {
  assert.ok(Object.isFrozen(LOCATOR_ACTIONS) && Object.isFrozen(LOCATOR_TEXT_KEYS));
  assert.deepEqual(locatorOf({ click: { role: 'button' }, widths: [320] }), { action: 'click', spec: { role: 'button' } });
  assert.deepEqual(locatorOf({ ariaSnapshot: { role: 'main' }, name: 'x' }), { action: 'ariaSnapshot', spec: { role: 'main' } });
  assert.equal(locatorOf({ goto: '/' }), undefined);
  assert.equal(locatorOf({ press: 'Enter' }), undefined);
});

test('localeContext: the cookie is set at the site root, also when the baseUrl has a path', () => {
  const l = { tag: 'pt', cookie: { name: 'a', value: 'b' } };
  assert.deepEqual(localeContext(l, 'http://x.test/app/en/').cookies, [{ name: 'a', value: 'b', url: 'http://x.test/' }]);
});
