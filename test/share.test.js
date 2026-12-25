import test from 'node:test';
import assert from 'node:assert/strict';
import { gameLink } from '../js/share.js';

const link = 'https://wdmxw.github.io/lithuanian-church-game/';

test('the link is the clean address', () => {
  const at = (origin, pathname) => gameLink({ origin, pathname, hash: '#/game', search: '?x' });
  assert.equal(at('https://wdmxw.github.io', '/lithuanian-church-game/'), link);
  assert.equal(at('https://wdmxw.github.io', '/lithuanian-church-game/index.html'), link);
});
