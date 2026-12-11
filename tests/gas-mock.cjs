// Simulation (mock) des services Google Apps Script, utilisée par les tests.
const vm = require('vm'), crypto = require('crypto'), fs = require('fs');

function mkSheet(name) {
  const rows = [];
  const sh = { name, rows,
    getName: () => name,
    getLastRow: () => rows.length, getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
    appendRow: (r) => rows.push(r.map(v => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v))),
    setFrozenRows() {}, deleteRow: (i) => rows.splice(i - 1, 1), deleteRows: (i, n) => rows.splice(i - 1, n),
    getRange: (r, c, nr = 1, nc = 1) => {
      if (typeof r === 'string') return { setNumberFormat() {} };
      return {
        setFontWeight() { return this; }, setBackground() { return this; },
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValue: (v) => { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; },
        setValues: (vals) => vals.forEach((vr, i) => { while (rows.length < r + i) rows.push([]); vr.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v; }); }),
        clearContent: () => { for (let i = 0; i < nr; i++) if (rows[r - 1 + i]) for (let j = 0; j < nc; j++) rows[r - 1 + i][c - 1 + j] = ''; },
      };
    },
  };
  return sh;
}
const b64 = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

function creerContexte(chemin) {
  const src = fs.readFileSync(chemin, 'utf8');
  const sheets = {}, cache = {}, props = {};
  const ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = mkSheet(n)), getSheets: () => Object.values(sheets), deleteSheet() {} }),
      getUi: () => ({ alert(m) { ctx._alertes.push(m); }, createMenu() { return { addItem() { return this; }, addToUi() {} }; }, ButtonSet: { OK_CANCEL: 1 }, Button: { OK: 1 }, prompt: () => ({ getSelectedButton: () => 1, getResponseText: () => '' }) }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 16).replace('T', ' '), getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      computeDigest: (_, s) => [...crypto.createHash('sha256').update(s).digest()], base64Encode: (b) => Buffer.from(b).toString('base64'),
      computeHmacSha256Signature: (v, k) => [...crypto.createHmac('sha256', k).update(v).digest()],
      base64EncodeWebSafe: (x) => b64(typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x)),
      base64DecodeWebSafe: (s) => [...Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64')],
      newBlob: (bytes) => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
    Logger: { log() {} }, console,
    MailApp: { sendEmail: (o) => { ctx._courriels.push(o); }, getRemainingDailyQuota: () => 90 }, _courriels: [], _alertes: [],
    Session: { getEffectiveUser: () => ({ getEmail: () => 'proprietaire@css.qc.ca' }), getScriptTimeZone: () => 'America/Toronto' },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const call = (action, payload = {}) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, ...payload }) } }).s);
  return { ctx, call, sheets, props, cache, src };
}

/** Vérifie un jeton signé du hub comme le ferait une application. Renvoie la charge utile ou null. */
function verifierJeton(jeton, secret) {
  const [corps, sig] = String(jeton).split('.');
  if (!corps || !sig) return null;
  const attendu = crypto.createHmac('sha256', secret).update(corps).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (attendu !== sig) return null;
  return JSON.parse(Buffer.from(corps.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}
/** Fabrique un jeton signé comme le hub (pour tester les applications). */
function signer(payload, secret) {
  const u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const corps = u(Buffer.from(JSON.stringify(payload), 'utf8'));
  return corps + '.' + u(crypto.createHmac('sha256', secret).update(corps).digest());
}
module.exports = { creerContexte, verifierJeton, mkSheet, signer };
