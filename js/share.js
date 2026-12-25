// Hands a text to the phone's share menu, or copies it.
import { say, t } from './i18n.js';

/** The game's own address, without anything after it. */
export const gameLink = (loc = location) => loc.origin + loc.pathname.replace(/index\.html$/, '');

const isPhone = () => matchMedia('(pointer: coarse)').matches;

/** Opens the phone's share menu, or copies the text, or shows it to be copied by hand. */
export async function share(text, button) {
  if (navigator.share && isPhone()) {
    try { return await navigator.share({ text }); } catch (e) {
      if (e.name === 'AbortError') return; // the player closed the menu
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    showCopied(button);
  } catch { showText(text); }
}

const timers = new WeakMap();
function showCopied(button) {
  const label = button.querySelector('span');
  clearTimeout(timers.get(button));
  say(label, () => t('share.copied'));
  timers.set(button, setTimeout(() => say(label, () => t(label.dataset.label)), 2500));
}

function showText(text) {
  const box = document.getElementById('share-box');
  const field = document.getElementById('share-text');
  field.value = text;
  box.showModal();
  field.focus();
  field.select();
}

/** Prepares a share button. Its label is in data-label. */
export function shareButton(button, text) {
  const label = button.querySelector('span');
  say(label, () => t(label.dataset.label));
  button.addEventListener('click', () => share(text(), button));
}
