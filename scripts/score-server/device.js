// Turns what a browser says about itself into something readable for the owner's page.
// Anyone can send a made-up text, so it is a clue and not proof.

// Apps like Facebook give Apple's own numbers for the models. A number not listed here is shown as it is.
const IPHONES = {
  '11,2': 'XS', '11,4': 'XS Max', '11,6': 'XS Max', '11,8': 'XR', '12,1': '11', '12,3': '11 Pro', '12,5': '11 Pro Max', '12,8': 'SE (2020)',
  '13,1': '12 mini', '13,2': '12', '13,3': '12 Pro', '13,4': '12 Pro Max', '14,2': '13 Pro', '14,3': '13 Pro Max', '14,4': '13 mini', '14,5': '13', '14,6': 'SE (2022)',
  '14,7': '14', '14,8': '14 Plus', '15,2': '14 Pro', '15,3': '14 Pro Max', '15,4': '15', '15,5': '15 Plus', '16,1': '15 Pro', '16,2': '15 Pro Max',
  '17,1': '16 Pro', '17,2': '16 Pro Max', '17,3': '16', '17,4': '16 Plus', '17,5': '16e', '18,1': '17 Pro', '18,2': '17 Pro Max', '18,3': '17', '18,4': 'Air',
};
// The first one that fits. Most browsers also call themselves Chrome or Safari, so those come last.
const BROWSERS = [
  ['Messenger', /FBAN\/Messenger|FB_IAB\/(?:MESSENGER|Orca)/i, /FBAV\/([\d.]+)/], ['Facebook app', /FBAN|FB_IAB/, /FBAV\/([\d.]+)/], ['Instagram app', /Instagram/, /Instagram ([\d.]+)/],
  ['TikTok app', /musical_ly|BytedanceWebview|TikTok/i], ['Snapchat app', /Snapchat/, /Snapchat\/?\s?([\d.]+)/], ['Samsung Internet', /SamsungBrowser/, /SamsungBrowser\/([\d.]+)/],
  ['Edge', /Edg/, /Edg(?:A|iOS)?\/([\d.]+)/], ['Opera', /OPR|OPT\//, /OP[RT]\/([\d.]+)/], ['Firefox', /Firefox|FxiOS/, /(?:Firefox|FxiOS)\/([\d.]+)/],
  ['Chrome', /Chrome|CriOS/, /(?:Chrome|CriOS)\/([\d.]+)/], ['Safari', /Version\/.*Safari/, /Version\/([\d.]+)/],
];
const find = (text, re) => text.match(re)?.[1] ?? '';
const short = (version) => version.replace(/(\.0)+$/, '');

/** ua: the browser's own line. details: what the game asked for as well (js/device.js), if the browser answers that. */
export function describeDevice(ua, details = {}) {
  const [name, , version] = BROWSERS.find(([, re]) => re.test(ua)) ?? [];
  let browser = name && [name, short(details.browser || (version ? find(ua, version) : ''))].filter(Boolean).join(' ');
  let model = '', system = '';
  const apple = find(ua, /\((iPhone|iPad|iPod)/);
  if (apple) {
    const number = find(ua, /iPhone(\d+,\d+)/), other = find(ua, /((?:iPad|iPod)\d+,\d+)/);
    model = number ? `iPhone ${IPHONES[number] ?? `(${number})`}` : other || apple;
    // Safari's own version is that of iOS. The one iOS gives is no longer kept up to date there.
    system = `iOS ${name === 'Safari' ? find(ua, /Version\/([\d.]+)/) : find(ua, /FBSV\/([\d.]+)/) || find(ua, /OS (\d+(?:_\d+)*)/).replaceAll('_', '.')}`;
  } else if (/Android/.test(ua)) {
    const said = find(ua, /Android [\d.]+; ([^;)]+?)(?: Build\/|[;)])/);
    model = details.model || (said && !['K', 'wv', 'Mobile', 'Tablet'].includes(said) ? said : 'Android, model not given');
    // "Android 10; K" is what Chrome says on every phone.
    system = `Android ${short(details.version || (said === 'K' ? '' : find(ua, /Android ([\d.]+)/)))}`;
  } else if (/Windows/.test(ua)) {
    model = 'Windows computer';
    system = !details.version ? 'Windows 10 or 11' : parseInt(details.version, 10) >= 13 ? 'Windows 11' : 'Windows 10';
  } else if (/CrOS/.test(ua)) { model = 'Chromebook'; system = 'ChromeOS'; }
  else if (/Mac OS X/.test(ua)) { model = 'Mac'; system = `macOS ${short(details.version || '')}`; }
  else if (/Linux/.test(ua)) { model = 'Linux computer'; system = 'Linux'; }
  if (!model || !browser) { if (!apple) return { model: 'Not a normal browser', system: '', browser: ua.slice(0, 60) || 'nothing sent', odd: true }; browser = 'Another app'; }
  return { model, system: system.trim(), browser, odd: false };
}
