// Maps: MapLibre with free OpenFreeMap tiles (no key needed).
import { kmOffset } from './scoring.js';
import { mark } from './i18n.js';

const maplibregl = globalThis.maplibregl;
export const LITHUANIA = [[20.9, 53.88], [26.9, 56.46]];
const STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

const CITIES = [
  ['Kaunas', 54.8985, 23.9036], ['Klaipėda', 55.7033, 21.1443], ['Šiauliai', 55.9349, 23.3137], ['Panevėžys', 55.7348, 24.3575],
  ['Alytus', 54.3963, 24.0459], ['Marijampolė', 54.5599, 23.3541], ['Utena', 55.4976, 25.5992], ['Telšiai', 55.9814, 22.2474], ['Tauragė', 55.2522, 22.2897],
];

const FALLBACK = {
  version: 8,
  sources: { osm: { type: 'raster', tileSize: 256, maxzoom: 19, tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

let stylePromise;
function loadStyle() {
  return (stylePromise ??= fetch(STYLE_URL, { signal: AbortSignal.timeout(8000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then(recolour)
    .catch(() => FALLBACK));
}

// Hides points of interest (churches are labelled there!) and brings the
// colours close to the road map used in GeoGuessr.
function recolour(style) {
  // Also drops layers nobody needs for guessing, so the map draws faster.
  const skip = ['poi', 'aeroway', 'housenumber', 'aerodrome_label'];
  style.layers = style.layers.filter((l) => !skip.includes(l['source-layer']) && l.id !== 'building-top');
  const fills = {
    water: '#9cc0f9', 'landcover-wood': '#c5e4cd', 'landcover-grass': '#d9efdd', 'landcover-grass-park': '#d3efd9', park: '#d3efd9',
    'landuse-residential': '#edeff1', 'landuse-suburb': '#edeff1',
  };
  for (const l of style.layers) {
    if (l.type === 'background') l.paint = { 'background-color': '#f5f6f5' };
    if (fills[l.id]) l.paint = { ...l.paint, 'fill-color': fills[l.id], ...(l.id === 'landcover-wood' && { 'fill-opacity': 0.75 }) };
    if (l.id.startsWith('waterway-') && l.type === 'line') l.paint = { ...l.paint, 'line-color': '#9cc0f9' };
    // Local names, as on road signs.
    if (['place', 'water_name', 'waterway'].includes(l['source-layer']) && l.layout?.['text-field']) l.layout['text-field'] = ['coalesce', ['get', 'name:latin'], ['get', 'name']];
  }
  // The tiles leave out every Lithuanian city but Vilnius until zoom 7
  // (Kaunas) or 8 (the rest).
  const city = style.layers.find((l) => l.id === 'label_city');
  if (city) {
    style.sources.cities = {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: CITIES.map(([name, lat, lng], rank) => ({ type: 'Feature', properties: { name, rank }, geometry: { type: 'Point', coordinates: [lng, lat] } })) },
    };
    const { 'source-layer': _, filter: __, minzoom: ___, ...base } = structuredClone(city);
    style.layers.push({ ...base, id: 'label_lt_city', source: 'cities', maxzoom: 8, filter: ['any', ['!=', ['get', 'name'], 'Kaunas'], ['<', ['zoom'], 7]], layout: { ...base.layout, 'text-field': ['get', 'name'], 'symbol-sort-key': ['get', 'rank'] } });
  }
  return style;
}

export function showLithuania(map) {
  map.jumpTo(map.cameraForBounds(LITHUANIA, { padding: 8 }));
}

/** Shows the hint circle, or removes it when there is none. */
export function drawCircle(map, circle) {
  const ring = circle ? Array.from({ length: 73 }, (_, i) => {
    const [north, east] = kmOffset(circle.lat, circle.km, (i % 72) * 5 * Math.PI / 180);
    return [circle.lng + east, circle.lat + north];
  }) : null;
  const data = { type: 'FeatureCollection', features: ring ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] : [] };
  const turn = (map.circleTurn = Symbol());
  map.ready.then(() => {
    if (turn !== map.circleTurn) return;
    const src = map.getSource('hint');
    if (src) return src.setData(data);
    if (!ring) return;
    map.addSource('hint', { type: 'geojson', data });
    map.addLayer({ id: 'hint-fill', type: 'fill', source: 'hint', paint: { 'fill-color': '#7950e5', 'fill-opacity': 0.14 } });
    map.addLayer({ id: 'hint-line', type: 'line', source: 'hint', paint: { 'line-color': '#7950e5', 'line-width': 3 } });
  });
}
export function showCircle(map, { lat, lng, km }) {
  const [north] = kmOffset(lat, km, 0);
  const [, east] = kmOffset(lat, km, Math.PI / 2);
  map.jumpTo(map.cameraForBounds([[lng - east, lat - north], [lng + east, lat + north]], { padding: 16 }));
}

export async function createMap(container, { interactive = true } = {}) {
  const map = new maplibregl.Map({
    container,
    style: structuredClone(await loadStyle()),
    bounds: LITHUANIA,
    fitBoundsOptions: { padding: 8 },
    minZoom: 4, maxZoom: 18,
    maxBounds: [[8, 49], [40, 61]],
    dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false,
    attributionControl: { compact: true },
    // Quick to react: no label fade-in, sharp enough without drawing 3x pixels,
    // and a click still counts if the hand moves a little.
    fadeDuration: 0, pixelRatio: Math.min(devicePixelRatio, 2), clickTolerance: 6, maxTileCacheZoomLevels: 8,
    interactive,
  });
  // One wheel notch is most of a zoom level, as in Google Maps (MapLibre's own setting is about a fifth of that).
  map.scrollZoom.setWheelZoomRate(1 / 60);
  map.scrollZoom.setZoomRate(1 / 30);
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
  map.touchZoomRotate.disableRotation();
  map.keyboard.disable();
  // Lines and circles can be added as soon as the style is in, before the tiles are.
  map.ready = new Promise((resolve) => map.once('style.load', resolve));
  // Keep the copyright line folded behind its (i) button on this small map.
  map.once('load', () => map.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
  labelMap(map);
  return map;
}

/** The open credits bar lies over the map. Clicks go through it until the player opens it with its own button. */
export function clickThroughCredits(map) {
  const bar = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  if (!bar) return;
  bar.classList.add('see-through');
  bar.querySelector('.maplibregl-ctrl-attrib-button')?.addEventListener('click', () => bar.classList.remove('see-through'));
  map.on('click', () => { bar.classList.remove('maplibregl-compact-show'); bar.classList.add('see-through'); });
}

/** Puts the player's language on the map's own buttons. */
function labelMap(map) {
  const find = (selector) => map.getContainer().querySelector(selector);
  for (const [selector, key] of [['.maplibregl-ctrl-zoom-in', 'zoom-in'], ['.maplibregl-ctrl-zoom-out', 'zoom-out'], ['.maplibregl-ctrl-attrib-button', 'map.credits']]) {
    const button = find(selector);
    if (button) for (const attribute of ['title', 'aria-label']) mark(button, attribute, key);
  }
  mark(map.getCanvas(), 'aria-label', 'map');
}

const svgPin = {
  guess: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4 21c0-4.6 3.6-7 8-7s8 2.4 8 7z"/></svg>',
  answer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 2h2v2h2v2h-2v2.2l4 3.3V21h-3.4v-4.2a1.6 1.6 0 0 0-3.2 0V21H7v-9.5l4-3.3V6H9V4h2z"/></svg>',
};

export function marker(map, kind, [lat, lng], { label, onClick, title } = {}) {
  const el = document.createElement(onClick ? 'button' : 'div');
  el.className = `pin pin-${kind}`;
  if (title) el.title = title;
  mark(el, 'aria-label', 'map.marker');
  const face = document.createElement('span');
  if (label) face.textContent = label; else face.innerHTML = svgPin[kind];
  el.append(face);
  if (onClick) { el.type = 'button'; el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); }); }
  return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map);
}

/** Shows guess/answer pairs with a dashed line between them. */
export class ResultMap {
  constructor(map) { this.map = map; this.markers = []; }

  show(rounds, { padding = 60, numbered = false, onPick } = {}) {
    this.clear();
    const lines = [];
    const bounds = new maplibregl.LngLatBounds();
    rounds.forEach((r, i) => {
      const a = [r.church.lat, r.church.lng];
      bounds.extend([a[1], a[0]]);
      this.markers.push(marker(this.map, 'answer', a, { label: numbered ? String(i + 1) : '', title: r.church.name, onClick: onPick && (() => onPick(i)) }));
      if (r.guess) {
        bounds.extend([r.guess[1], r.guess[0]]);
        const pin = marker(this.map, 'guess', r.guess);
        mark(pin.getElement(), 'title', 'map.your-guess');
        this.markers.push(pin);
        lines.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[r.guess[1], r.guess[0]], [a[1], a[0]]] } });
      }
    });
    const draw = () => {
      const data = { type: 'FeatureCollection', features: lines };
      const src = this.map.getSource('lines');
      if (src) return src.setData(data);
      this.map.addSource('lines', { type: 'geojson', data });
      this.map.addLayer({ id: 'lines', type: 'line', source: 'lines', layout: { 'line-cap': 'butt' }, paint: { 'line-color': '#111', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
    };
    const turn = (this.turn = Symbol());
    this.map.ready.then(() => turn === this.turn && draw());
    this.map.resize();
    // Pins stand above their point, so leave extra room at the top.
    this.map.fitBounds(bounds, { padding: { top: padding + 40, bottom: padding, left: padding, right: padding }, maxZoom: 14, duration: 700 });
  }

  clear() { this.markers.forEach((m) => m.remove()); this.markers = []; }
}
