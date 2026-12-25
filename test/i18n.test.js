import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TEXTS } from '../js/texts.js';
import { errorText, fmtDay, num, pluralForm, setLang, t } from '../js/i18n.js';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const code = fs.readdirSync(new URL('../js/', import.meta.url)).filter((f) => f !== 'texts.js').map((f) => read(`js/${f}`)).join('\n');
const pages = ['index.html', 'stats.html'].map(read);
const { churches } = JSON.parse(read('data/churches.json'));

test('every text is in both languages', () => {
  for (const [key, texts] of Object.entries(TEXTS)) {
    assert.equal(texts.length, 2, key);
    for (const text of texts) assert.ok(typeof text === 'string' && text.trim(), key);
    const [en, lt] = texts;
    // The same values go in, and the links lead to the same places.
    const values = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
    assert.deepEqual(values(lt), values(en), key);
    const links = (s) => [...s.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
    assert.deepEqual(links(lt), links(en), key);
    for (const m of en.matchAll(/\{\w+((?:\|[^{}|]*)+)\}/g)) assert.equal(m[1].split('|').length - 1, 2, key);
    for (const m of lt.matchAll(/\{\w+((?:\|[^{}|]*)+)\}/g)) assert.equal(m[1].split('|').length - 1, 3, key);
    assert.ok(!/["”'’]/.test(lt), `${key}: use „ and “`);
    assert.equal(lt.split('„').length, lt.split('“').length, key);
  }
});

test('every text the game asks for exists', () => {
  const used = new Set([...code.matchAll(/\bt\('([^']+)'/g), ...code.matchAll(/(?:mark\([^;]*?, |toast\(|fatal\()'([a-z][\w.-]+)'\)/g)].map((m) => m[1]));
  for (const page of pages) for (const m of page.matchAll(/data-(?:t(?:-[a-z-]+)?|label)="([^"]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 100);
  for (const key of used) assert.ok(TEXTS[key], key);
  for (const { style } of churches) if (style) assert.ok(TEXTS[`style.${style}`], style);
});

test('the English in the pages is the same as in texts.js', () => {
  const plain = (html) => html.replace(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '[$2]($1)');
  let count = 0;
  for (const page of pages) {
    for (const m of page.matchAll(/<([a-z0-9]+)[^<>]*\sdata-t="([^"]+)"[^<>]*>(.*?)<\/\1>/g)) { assert.equal(plain(m[3]), TEXTS[m[2]][0], m[2]); count++; }
    for (const m of page.matchAll(/<[^<>]*\sdata-t-([a-z-]+)="([^"]+)"[^<>]*>/g)) for (const [, attribute, key] of m[0].matchAll(/data-t-([a-z-]+)="([^"]+)"/g)) {
      assert.equal(m[0].match(new RegExp(`\\s${attribute}="([^"]*)"`))[1], TEXTS[key][0], key); count++;
    }
    assert.equal([...page.matchAll(/data-lang="(en|lt)"/g)].length % 2, 0);
  }
  assert.equal(count, pages.join('').split(/data-t(?:-[a-z-]+)?="/).length - 1);
});

test('every error a player can get has a translation', () => {
  const thrown = [...read('js/scoring.js').matchAll(/fail\((?:'([^']+)'|`([^`]+)`)\)/g), ...(read('js/store.js') + read('js/app.js')).matchAll(/(?:new Error\((?:j\.error \|\| )?|saveError\()'([^']+)'/g)]
    .map((m) => (m[1] ?? m[2]).replace('${ROUNDS}', '5')).filter((m) => m !== 'No stats');
  const answers = [...read('scripts/upload-inbox.gs').split('function count')[0].matchAll(/error: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(thrown.length > 15 && answers.length > 2);
  setLang('lt');
  for (const message of [...thrown, ...answers]) assert.notEqual(errorText(message), message, message);
  assert.equal(errorText('Something new'), 'Something new');
  setLang('en');
  for (const message of thrown) assert.equal(errorText(message), message);
});

test('Lithuanian plurals', () => {
  const days = (n) => ['diena', 'dienos', 'dienų'][pluralForm(n, 'lt')];
  for (const n of [1, 21, 31, 101, 1001, 121]) assert.equal(days(n), 'diena', String(n));
  for (const n of [2, 3, 9, 22, 29, 102, 4.5]) assert.equal(days(n), 'dienos', String(n));
  for (const n of [0, 10, 11, 12, 19, 20, 30, 100, 111, 112, 119, 1011]) assert.equal(days(n), 'dienų', String(n));
  assert.deepEqual([0, 1, 2, 21].map((n) => pluralForm(n, 'en')), [1, 0, 1, 1]);
  assert.equal(t('free.churches', { n: 30 }, 'lt'), '30 bažnyčių, 5 raundai');
  assert.equal(t('result.points', { n: 4371 }, 'lt').replace(/\s/g, ' '), '4 371 taškas');
});

test('numbers, dates and missing translations', () => {
  setLang('en');
  assert.equal(num(21340), '21,340'); assert.equal(fmtDay('2026-12-26'), '26 Dec'); assert.equal(fmtDay('2027-01-05', { year: true }), '5 Jan 2027');
  setLang('lt');
  assert.equal(num(21340).replace(/\s/g, ' '), '21 340'); assert.equal(num(4.3), '4,3');
  assert.equal(fmtDay('2026-12-26'), 'gruodžio 26 d.'); assert.equal(fmtDay('2027-01-05', { year: true }), '2027 m. sausio 5 d.');
  TEXTS['test.missing'] = ['{n|day|days}, only English'];
  assert.equal(t('test.missing', { n: 21 }), 'days, only English');
  delete TEXTS['test.missing'];
  setLang('en');
});
