// Runs the Google script here, with stand-ins for Google's services.
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

/** With a key it takes results only from the score server, without one from everybody. */
export function googleScript(clock = { now: Date.now() }, key = '') {
  const props = new Map();
  const store = { getProperties: () => Object.fromEntries(props), getProperty: (k) => props.get(k) ?? null, setProperties: (o) => Object.entries(o).forEach(([k, v]) => props.set(k, v)), deleteProperty: (k) => props.delete(k) };
  const context = vm.createContext({
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, text) => [...new Int8Array(crypto.createHash(a).update(text).digest())], formatDate: (d, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) },
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => text }) },
  });
  vm.runInContext(fs.readFileSync(new URL('../scripts/upload-inbox.gs', import.meta.url), 'utf8'), context);
  context.KEY_HASH = key && crypto.createHash('sha256').update(key).digest('hex');
  return { props, post: (contents) => JSON.parse(context.doPost({ postData: { contents } })), get: (parameter = {}) => JSON.parse(context.doGet({ parameter })) };
}
