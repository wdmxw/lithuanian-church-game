// The box a banned player gets when uploading, where they can protest once.
import { errorText, say, t } from './i18n.js';
import { sendProtest } from './store.js';

const $ = (id) => document.getElementById(id);

/** state: 'new' = can still protest, 'sent' = waiting for an answer, 'kept' = read, and the ban stays. */
export function showBlocked(state) {
  draw(state);
  if (!$('blocked-box').open) $('blocked-box').showModal();
}

function draw(state) {
  say($('blocked-about'), () => t(`blocked.${['sent', 'kept'].includes(state) ? state : 'new'}`));
  say($('protest-error'), () => '');
  $('protest-form').hidden = true;
  $('blocked-buttons').hidden = false;
  $('protest').hidden = state !== 'new';
}

export function startBlocked() {
  $('blocked-close').addEventListener('click', () => $('blocked-box').close());
  $('protest-cancel').addEventListener('click', () => $('blocked-box').close());
  $('protest').addEventListener('click', () => {
    $('blocked-buttons').hidden = true;
    $('protest-form').hidden = false;
    $('protest-text').focus();
  });
  $('protest-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    say($('protest-error'), () => '');
    $('protest-send').disabled = true;
    try {
      await sendProtest($('protest-text').value);
      $('protest-text').value = '';
      draw('sent');
    } catch (err) { say($('protest-error'), () => errorText(err.message)); }
    $('protest-send').disabled = false;
  });
}
