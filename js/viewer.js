// Full-screen photo viewer: drag, pinch, wheel and double-click zoom.
export class PhotoViewer {
  constructor(root) {
    this.root = root;
    this.img = root.querySelector('.photo-img');
    this.back = root.querySelector('.photo-back');
    this.locked = false;
    this.pointers = new Map();
    this.view = { s: 1, x: 0, y: 0 };
    root.addEventListener('pointerdown', (e) => this.#down(e));
    root.addEventListener('pointermove', (e) => this.#move(e));
    for (const t of ['pointerup', 'pointercancel']) root.addEventListener(t, (e) => this.#up(e));
    root.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.locked) return;
      this.zoom(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0025), e.clientX, e.clientY);
    }, { passive: false });
    root.addEventListener('dblclick', (e) => !this.locked && this.zoom(1.8, e.clientX, e.clientY, true));
    new ResizeObserver(() => this.reset()).observe(root);
  }

  /** Resolves when the photo is on screen. Rejects if it cannot be loaded. */
  async show(src, { locked = false } = {}) {
    const token = (this.token = Symbol());
    this.locked = locked;
    this.root.classList.toggle('locked', locked);
    this.root.classList.add('loading');
    const pre = new Image();
    pre.src = src;
    try { await pre.decode(); } catch (e) {
      if (token === this.token) this.root.classList.remove('loading');
      throw e;
    }
    if (token !== this.token) return false;
    this.img.src = src;
    this.back.style.backgroundImage = `url("${src}")`;
    this.size = [pre.naturalWidth, pre.naturalHeight];
    this.root.classList.remove('loading');
    this.reset();
    return true;
  }

  /** Forgets a photo that is still loading. */
  cancel() { this.token = null; }

  #scales() {
    const { clientWidth: w, clientHeight: h } = this.root;
    const [iw, ih] = this.size;
    return { fit: Math.min(w / iw, h / ih), cover: Math.max(w / iw, h / ih) };
  }

  /** Start view: fills the screen, or shows the whole photo when it cannot be moved. */
  reset(animate = false) {
    if (!this.size) return;
    const { fit, cover } = this.#scales();
    this.view = { s: this.locked ? fit : cover, x: 0, y: 0 };
    this.#draw(animate);
  }

  get canPan() {
    if (!this.size || this.locked) return false;
    const { fit, cover } = this.#scales();
    return cover / fit > 1.15;
  }

  zoom(factor, cx, cy, animate = false) {
    if (!this.size || this.locked) return;
    const r = this.root.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left - r.width / 2;
    const py = (cy ?? r.top + r.height / 2) - r.top - r.height / 2;
    const { fit, cover } = this.#scales();
    const s = Math.min(Math.max(this.view.s * factor, fit), Math.max(cover * 5, 2));
    const k = s / this.view.s;
    this.view = { s, x: px - (px - this.view.x) * k, y: py - (py - this.view.y) * k };
    this.#draw(animate);
  }

  #draw(animate) {
    const v = this.view;
    const mx = Math.max(0, (this.size[0] * v.s - this.root.clientWidth) / 2);
    const my = Math.max(0, (this.size[1] * v.s - this.root.clientHeight) / 2);
    v.x = Math.min(mx, Math.max(-mx, v.x));
    v.y = Math.min(my, Math.max(-my, v.y));
    this.img.style.transition = animate ? 'transform .2s ease-out' : 'none';
    this.img.style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) scale(${v.s})`;
  }

  #down(e) {
    if (this.locked || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.root.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    this.root.classList.add('grabbing');
  }

  #move(e) {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.size) return;
    const now = [e.clientX, e.clientY];
    if (this.pointers.size === 1) {
      this.view.x += now[0] - prev[0];
      this.view.y += now[1] - prev[1];
      this.#draw();
    } else if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
      const after = Math.hypot(now[0] - other[0], now[1] - other[1]);
      this.view.x += (now[0] - prev[0]) / 2;
      this.view.y += (now[1] - prev[1]) / 2;
      if (before > 0) this.zoom(after / before, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
    }
    this.pointers.set(e.pointerId, now);
  }

  #up(e) {
    this.pointers.delete(e.pointerId);
    if (!this.pointers.size) this.root.classList.remove('grabbing');
  }
}
