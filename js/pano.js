import { mark } from './i18n.js';

// Google 360° view: the free "Embed a map" frame, turned towards the church.
// The photos stay with Google, so this needs no key but does need a connection.

// Google puts a card with the address in the top left corner, which would give
// the answer away. The frame starts this far above the screen to leave it out.
const CARD_HEIGHT = 96;
const TIMEOUT_MS = 15_000;
// The frame reports "loaded" before the picture is drawn. How long that takes
// can't be seen from outside, but it is slow when loading was slow.
const settleTime = (loadMs) => Math.min(5000, Math.max(1200, loadMs));

// h: compass direction, t: how far up, z: zoom, for a church that is far away.
export const panoSrc = ({ id, lat, lng, h = 0, t = 0, z = 0.4 }) =>
  `https://www.google.com/maps/embed?pb=!4v1!6m8!1m7!1s${encodeURIComponent(id)}!2m2!1d${lat}!2d${lng}!3f${h}!4f${t}!5f${z}`;
export const panoLink = ({ id }) => `https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(id)}`;

export class PanoViewer {
  constructor(root) {
    this.root = root;
    this.box = root.querySelector('.pano');
    this.box.style.setProperty('--card', `${CARD_HEIGHT}px`);
    this.frames = new Map();
  }

  /** Starts loading a view behind the current one. extra: ms more for the picture, where the clock is short. */
  preload(pano, extra = 0) {
    let f = this.frames.get(pano.id);
    if (f) return f;
    const el = document.createElement('iframe');
    mark(el, 'title', 'game.view');
    // Only a finger or the mouse turns the view, not moving the phone.
    el.allow = "accelerometer 'none'; gyroscope 'none'; magnetometer 'none'";
    f = { el };
    f.ready = new Promise((resolve, reject) => {
      const start = performance.now();
      const timer = setTimeout(() => reject(new Error('360° view timed out')), TIMEOUT_MS);
      el.addEventListener('load', () => { clearTimeout(timer); setTimeout(resolve, settleTime(performance.now() - start) + extra); }, { once: true });
    });
    f.ready.catch(() => {}); // Handled in show(); a failed preload alone is no problem.
    el.src = panoSrc(pano);
    this.box.append(el);
    this.frames.set(pano.id, f);
    return f;
  }

  /** Resolves with true when the view is on screen. Rejects if it does not load. */
  async show(pano, extra) {
    const token = (this.token = Symbol());
    this.root.classList.add('has-pano', 'loading');
    const f = this.preload(pano, extra);
    this.#keepOnly(pano.id);
    f.el.classList.add('on');
    try { await f.ready; } catch (e) {
      if (token !== this.token) return false;
      this.hide();
      throw e;
    }
    if (token !== this.token) return false;
    this.root.classList.remove('loading');
    return true;
  }

  /** Removes the view. Showing it again starts from the first position. */
  hide() {
    this.token = null;
    this.#keepOnly(null);
    this.root.classList.remove('has-pano', 'loading');
  }

  #keepOnly(id) {
    for (const [key, f] of this.frames) if (key !== id) { f.el.remove(); this.frames.delete(key); }
  }
}
