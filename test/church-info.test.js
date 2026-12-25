import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const { churches } = read('data/churches.json');
const info = read('data/church-info.json');

/** A text in both languages, with nothing extra around it. */
function bothLanguages(text, where) {
  for (const l of ['en', 'lt']) {
    assert.equal(typeof text?.[l], 'string', `${where}: ${l}`);
    assert.ok(text[l].length > 1 && text[l] === text[l].trim(), `${where}: ${l}`);
  }
  assert.doesNotMatch(text.lt, /["”’']/, `${where}: Lithuanian quotation marks are „ “`);
}

test('every church in the game has its information, and no other church does', () => {
  assert.deepEqual(Object.keys(info.churches).sort(), churches.map((c) => c.id).sort());
});

test('names, places and facts are there in both languages', () => {
  for (const [key, county] of Object.entries(info.counties)) bothLanguages(county, key);
  for (const [key, style] of Object.entries(info.styles)) bothLanguages(style, key);
  for (const [key, municipality] of Object.entries(info.municipalities)) {
    bothLanguages(municipality, key);
    assert.ok(info.counties[municipality.county], `${key}: county`);
  }
  for (const [id, c] of Object.entries(info.churches)) {
    bothLanguages(c.name, id);
    assert.ok(info.municipalities[c.municipality], `${id}: municipality`);
    assert.ok(c.facts.length >= 2 && c.facts.length <= 4, `${id}: 2 to 4 facts`);
    for (const fact of c.facts) {
      bothLanguages(fact, id);
      assert.notEqual(fact.en, fact.lt, id);
      assert.ok(fact.en.length <= 160 && fact.lt.length <= 160, `${id}: a short fact`);
    }
    // Things that could not be confirmed are left out, never empty.
    if ('built' in c) bothLanguages(c.built, `${id}: built`);
    if ('architect' in c) bothLanguages(c.architect, `${id}: architect`);
    if ('styles' in c) assert.ok(c.styles.length > 0 && c.styles.every((s) => info.styles[s]), `${id}: styles`);
  }
  assert.equal(new Set(Object.values(info.churches).map((c) => c.name.en)).size, churches.length, 'different names');
  assert.equal(new Set(Object.values(info.churches).map((c) => c.name.lt)).size, churches.length, 'different names');
});

test('every church has a source, and its first one is its own Wikipedia article', () => {
  for (const church of churches) {
    const { sources } = info.churches[church.id];
    assert.equal(sources[0].url, church.wiki);
    for (const source of sources) {
      assert.ok(['wiki-lt', 'wiki-en', 'register'].includes(source.type), church.name);
      assert.match(source.url, /^https:\/\/(lt|en)\.wikipedia\.org\/wiki\/|^https:\/\/kvr\.kpd\.lt\//);
    }
    assert.equal(new Set(sources.map((s) => s.url)).size, sources.length, church.name);
  }
});
