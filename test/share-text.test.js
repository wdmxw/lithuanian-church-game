import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setLang } from '../js/i18n.js';
import { shareText, square } from '../js/share-text.js';

const { churches } = JSON.parse(fs.readFileSync(new URL('../data/churches.json', import.meta.url)));
const link = 'https://wdmxw.github.io/lithuanian-church-game/';
const spaces = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('squares by points', () => {
  assert.deepEqual([5000, 4000, 3999, 2000, 1999, 500, 499, 0].map(square), ['🟩', '🟩', '🟨', '🟨', '🟧', '🟧', '🟥', '🟥']);
});

test('share text in both languages', () => {
  const daily = { level: 'daily', day: '2026-12-26', points: [5000, 4900, 3900, 4540, 0], link };
  setLang('en');
  assert.equal(shareText(daily), `Kur Bažnyčia? Daily, 26 Dec\n18,340 / 25,000\n🟩🟩🟨🟩🟥\n${link}`);
  assert.equal(shareText({ level: 'hard', points: [500, 0, 0, 0, 0], link }), `Kur Bažnyčia? Hard\n500 / 25,000\n🟧🟥🟥🟥🟥\n${link}`);
  setLang('lt');
  assert.equal(spaces(shareText(daily)), `Kur Bažnyčia? Dienos iššūkis, gruodžio 26 d.\n18 340 / 25 000\n🟩🟩🟨🟩🟥\n${link}`);
  assert.equal(spaces(shareText({ level: 'easy', points: [4000, 2000, 500, 0, 1], link })), `Kur Bažnyčia? Lengvas lygis\n6 501 / 25 000\n🟩🟨🟧🟥🟥\n${link}`);
  // Nothing that gives an answer away.
  for (const c of churches) for (const word of [c.id, c.name, c.town]) assert.ok(!shareText(daily).includes(word), word);
  setLang('en');
});
