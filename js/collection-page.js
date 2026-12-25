// The "Collection" page: the churches found so far, and a page for each of them.
// Nothing about a church that is not found yet may be put on the page.
import { countyOf, loadInfo, said } from './church-info.js';
import { filterFound, progress } from './collection.js';
import { fmtDay, lang, num, t } from './i18n.js';
import { LITHUANIA, createMap, marker } from './maps.js';

const $ = (id) => document.getElementById(id);
const NO_INFO = { churches: {}, municipalities: {}, counties: {}, styles: {} };
// Pins stand above their point, so there is more room at the top.
const allOfLithuania = (map) => map.jumpTo(map.cameraForBounds(LITHUANIA, { padding: { top: 30, bottom: 8, left: 8, right: 8 } }));
const small = (photo) => `photos-small/${photo.file.replace(/\.\w+$/, '.webp')}`;
const link = (el, url, text) => el('a', { href: url, target: '_blank', rel: 'noopener', textContent: text });

export class CollectionPage {
  /** helpers: { el, fmtDistance, creditNodes, photoSrc } from app.js */
  constructor(churches, helpers) {
    this.churches = churches;
    Object.assign(this, helpers);
    for (const [id, type] of [['c-search', 'input'], ['c-county', 'change'], ['c-style', 'change']]) $(id).addEventListener(type, () => this.drawCards());
    $('c-filters').addEventListener('submit', (e) => e.preventDefault());
  }

  /** Shows one part of the page: the list, one church, or "finish your round first". */
  part(name) {
    for (const id of ['c-list', 'c-church', 'c-busy']) $(id).hidden = id !== name;
  }

  async open(found, id) {
    const turn = (this.turn = Symbol());
    this.found = found;
    this.church = this.churches.find((c) => c.id === id && Object.hasOwn(found, id));
    this.part(this.church ? 'c-church' : 'c-list');
    // The numbers are ready at once. The rest needs the file with the names and facts.
    if (!this.church) this.drawProgress();
    if (!this.info) {
      const info = await loadInfo().catch((e) => { console.warn(e); return null; });
      if (info) this.info = info;
      if (turn !== this.turn) return;
    }
    $('c-error').hidden = !!this.info;
    if (this.church) this.drawChurch(); else this.drawList();
  }

  name(c) { return said(this.info?.churches[c.id]?.name) || c.name; }

  drawProgress() {
    const { found, all, left } = (this.now = progress(this.churches, this.found));
    $('c-progress').textContent = t('collection.progress', { n: found.length, all });
    $('c-bar').style.width = `${(found.length / all) * 100}%`;
    $('c-left').textContent = found.length === all ? t('collection.all-found') : t('collection.left', left);
    $('c-empty').hidden = found.length > 0;
    $('c-filters').hidden = $('c-map-card').hidden = !found.length;
  }

  drawList() {
    this.drawProgress();
    // Only what the found churches have: a longer list would give the others away.
    const options = (select, all, dictionary, keys) => {
      const chosen = select.value;
      const known = [...new Set(keys)].filter((k) => dictionary[k]).map((k) => [k, said(dictionary[k])]).sort((a, b) => a[1].localeCompare(b[1], lang()));
      select.replaceChildren(...[['', all], ...known].map(([value, textContent]) => this.el('option', { value, textContent })));
      select.value = known.some(([k]) => k === chosen) ? chosen : '';
      select.hidden = !known.length;
    };
    const info = this.info ?? NO_INFO;
    options($('c-county'), t('collection.all-counties'), info.counties, this.now.found.map((c) => countyOf(info, c.id)));
    options($('c-style'), t('collection.all-styles'), info.styles, this.now.found.flatMap((c) => info.churches[c.id]?.styles ?? []));
    this.drawCards();
  }

  drawCards() {
    const { el } = this;
    const filter = { text: $('c-search').value, county: $('c-county').value, style: $('c-style').value };
    const list = filterFound(this.now.found, this.info ?? NO_INFO, filter)
      .sort((a, b) => a.town.localeCompare(b.town, 'lt') || this.name(a).localeCompare(this.name(b), lang()));
    const filtered = !!(filter.text.trim() || filter.county || filter.style);
    const missing = filtered ? 0 : this.now.all - this.now.found.length;
    $('c-none').hidden = !filtered || list.length > 0;
    $('c-cards').replaceChildren(...list.map((c) => {
      const img = el('img', { loading: 'lazy', width: 480, height: 360, alt: '', src: small(c.photos[0]) });
      img.addEventListener('error', () => { img.src = this.photoSrc(c.photos[0]); }, { once: true });
      return el('li', {}, el('a', { href: `#/collection/${c.id}` }, img, el('b', { textContent: this.name(c) }), el('small', { textContent: c.town })));
    }), ...Array.from({ length: missing }, () => {
      const li = el('li', { className: 'locked', textContent: '?' });
      li.setAttribute('aria-hidden', 'true'); // their number is said above
      return li;
    }));
    this.drawMap('c-map', list.map((c) => ({ at: [c.lat, c.lng], title: this.name(c), onClick: () => { location.hash = `#/collection/${c.id}`; } })), allOfLithuania);
  }

  /** Each map is made the first time it is needed. Without WebGL the page works without it. */
  async drawMap(id, pins, view) {
    const box = $(id);
    const turn = (box.turn = Symbol());
    if (box.closest('[hidden]') || !box.offsetParent) return;
    try {
      const map = await (box.map ??= createMap(box).then((map) => { map.scrollZoom.disable(); return map; }));
      if (box.turn !== turn) return;
      map.resize();
      box.pins?.forEach((pin) => pin.remove());
      box.pins = pins.map(({ at, title, onClick }) => {
        const pin = marker(map, 'answer', at, { title, onClick });
        const node = pin.getElement();
        node.removeAttribute('data-t-aria-label');
        node.setAttribute('aria-label', title);
        return pin;
      });
      if (box.shown !== view) view(map);
      box.shown = view;
    } catch (e) {
      console.warn(e);
      box.hidden = true;
    }
  }

  drawChurch() {
    const { el, church: c } = this;
    const info = this.info ?? NO_INFO, i = info.churches[c.id];
    const municipality = info.municipalities[i?.municipality];
    const name = this.name(c);
    const degrees = (n) => num(n, { minimumFractionDigits: 5, maximumFractionDigits: 5 });
    $('c-name').textContent = name;
    // Lines without confirmed information are left out.
    $('c-about').replaceChildren(...[
      ['church.town', c.town],
      ['church.municipality', said(municipality)],
      ['church.county', said(info.counties[municipality?.county])],
      ['church.coordinates', t('church.degrees', { lat: degrees(c.lat), lng: degrees(c.lng) })],
      ['church.built', said(i?.built)],
      ['church.style', i?.styles?.map((s) => said(info.styles[s])).join(', ')],
      ['church.architect', said(i?.architect)],
      ['church.best', this.fmtDistance(this.found[c.id].km)],
      ['church.first', fmtDay(this.found[c.id].date, { year: true })],
    ].filter(([, text]) => text).map(([key, text]) => el('div', {}, el('dt', { textContent: t(key) }), el('dd', { textContent: text }))));
    $('c-facts-card').hidden = !i?.facts;
    $('c-facts').replaceChildren(...(i?.facts ?? []).map((fact) => el('li', { textContent: said(fact) })));
    $('c-sources').replaceChildren(...(i?.sources ?? [{ type: 'wiki-lt', url: c.wiki }]).map((s) => el('li', {}, link(el, s.url, t(`source.${s.type}`)))));
    const place = $('c-place');
    place.href = `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;

    const show = (n) => {
      const photo = c.photos[n];
      $('c-photo').src = this.photoSrc(photo);
      $('c-photo').alt = name;
      $('c-credit').replaceChildren(...this.creditNodes(photo));
      [...$('c-photos').children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === n)));
    };
    const same = $('c-photos').church === c.id; // after a change of language the same photo stays
    const chosen = same ? Math.max(0, [...$('c-photos').children].findIndex((b) => b.getAttribute('aria-pressed') === 'true')) : 0;
    $('c-photos').church = c.id;
    $('c-photos').hidden = c.photos.length < 2;
    $('c-photos').replaceChildren(...c.photos.map((photo, n) => {
      const b = el('button', { type: 'button', textContent: n + 1, title: t('church.photo', { n: n + 1 }) });
      b.setAttribute('aria-label', b.title);
      b.addEventListener('click', () => show(n));
      return b;
    }));
    show(chosen);
    this.drawMap('c-church-map', [{ at: [c.lat, c.lng], title: name }], (map) => map.jumpTo({ center: [c.lng, c.lat], zoom: 12 }));
  }
}
