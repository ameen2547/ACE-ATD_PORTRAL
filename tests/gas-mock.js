/* Minimal in-memory Apps Script mock: enough of SpreadsheetApp/Properties/Cache/Utilities/Lock/Html to run Code.gs + AceHub.gs. */
const crypto = require('crypto');
const fs = require('fs');
const vm = require('vm');

function pad(n) { return String(n).padStart(2, '0'); }
function fmtDate(d, tz, pattern) {
  // Bangkok = UTC+7, no DST
  const t = new Date(d.getTime() + 7 * 3600000);
  const map = { yyyy: t.getUTCFullYear(), yy: String(t.getUTCFullYear()).slice(2), MM: pad(t.getUTCMonth() + 1), dd: pad(t.getUTCDate()), HH: pad(t.getUTCHours()), mm: pad(t.getUTCMinutes()), ss: pad(t.getUTCSeconds()), XXX: '+07:00' };
  return pattern.replace(/'T'/g, 'T').replace(/yyyy|yy|MM|dd|HH|mm|ss|XXX/g, k => map[k]);
}

class Range {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.sheet.data[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; }
  getDisplayValues() { return this.getValues().map(r => r.map(v => v instanceof Date ? fmtDate(v, '', 'yyyy-MM-dd') : String(v))); }
  getValue() { return this.getValues()[0][0]; }
  setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { const ri = this.r - 1 + i; while (this.sheet.data.length <= ri) this.sheet.data.push([]); this.sheet.data[ri][this.c - 1 + j] = v; })); return this; }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat() { return this; }
  setNumberFormats() { return this; }
  setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) { const row = this.sheet.data[this.r - 1 + i]; if (row) row[this.c - 1 + j] = ''; } return this; }
}
class Sheet {
  constructor(name, data) { this.name = name; this.data = data || []; }
  getName() { return this.name; }
  getLastRow() { let n = this.data.length; while (n > 0 && (this.data[n - 1] || []).every(v => v === '' || v === undefined || v === null)) n--; return n; }
  getLastColumn() { return this.data.reduce((m, r) => { let n = r.length; while (n > 0 && (r[n - 1] === '' || r[n - 1] === undefined)) n--; return Math.max(m, n); }, 0); }
  getMaxRows() { return Math.max(1000, this.data.length); }
  getMaxColumns() { return Math.max(26, this.getLastColumn()); }
  getRange(r, c, nr, nc) { if (typeof r === 'string') throw new Error('A1 not supported'); return new Range(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(row) { this.data.splice(this.getLastRow(), 0, row.slice()); return this; }
  clearContents() { this.data = []; return this; }
  clear() { this.data = []; return this; }
  deleteRow(r) { this.data.splice(r - 1, 1); }
  deleteRows(r, n) { this.data.splice(r - 1, n); }
  insertColumnAfter() {} setFrozenRows() {} autoResizeColumns() {} getSheetId() { return 1; } setColumnWidth() {} hideSheet() {}
}
class Spreadsheet {
  constructor(id) { this.id = id; this.sheets = []; }
  getId() { return this.id; }
  getName() { return 'mock-' + this.id; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets.slice(); }
  getUrl() { return 'https://example.invalid/' + this.id; }
}

function makeEnv(opts) {
  const books = {};
  const props = Object.assign({}, opts.props || {});
  const cache = {};
  const db = new Spreadsheet('DB'); books.DB = db;
  const src = new Spreadsheet('SRC'); books.SRC = src;
  const ctx = {
    console: { log() {}, error() {}, warn() {} },
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map, Promise, parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    SpreadsheetApp: { openById: id => { if (books[id]) return books[id]; throw new Error('no book ' + id); }, getActiveSpreadsheet: () => db, create: () => db, flush() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; },
      getProperties: () => Object.assign({}, props), setProperties: o => Object.assign(props, o) }) },
    CacheService: { getScriptCache: () => ({
      get: k => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = String(v); }, remove: k => { delete cache[k]; },
      putAll: o => Object.assign(cache, o), getAll: ks => { const o = {}; ks.forEach(k => { if (k in cache) o[k] = cache[k]; }); return o; }, removeAll: ks => ks.forEach(k => delete cache[k]) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {}, hasLock: () => true }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: fmtDate,
      computeDigest: (alg, text) => { const h = crypto.createHash(alg === 'MD5' ? 'md5' : 'sha256').update(String(text), 'utf8').digest(); return Array.from(h).map(b => (b > 127 ? b - 256 : b)); },
      base64Encode: v => Buffer.from(v.map ? v.map(b => (b + 256) % 256) : String(v)).toString('base64'),
      base64DecodeWebSafe: t => Array.from(Buffer.from(String(t), 'base64url')).map(b => (b > 127 ? b - 256 : b)),
      base64Decode: t => { if (!/^[A-Za-z0-9+/]*=*$/.test(t)) throw new Error('bad base64'); return Array.from(Buffer.from(t, 'base64')).map(b => (b > 127 ? b - 256 : b)); },
      newBlob: (v, type, name) => ({ getBytes: () => v, getContentType: () => type, getName: () => name, getDataAsString: () => typeof v === 'string' ? v : Buffer.from(v.map(b => (b + 256) % 256)).toString('utf8') }),
      gzip: blob => ({ getBytes: () => Array.from(require('zlib').gzipSync(Buffer.from(blob.getDataAsString(), 'utf8'))) }),
      ungzip: blob => { const t = require('zlib').gunzipSync(Buffer.from(blob.getBytes().map(b => (b + 256) % 256))); return { getDataAsString: () => t.toString('utf8') }; },
      base64EncodeWebSafe: v => Buffer.from(Array.isArray(v) ? v.map(b => (b + 256) % 256) : String(v)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      computeHmacSha256Signature: (text, key) => Array.from(crypto.createHmac('sha256', key).update(String(text), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'SHA_256', MD5: 'MD5' }, Charset: { UTF_8: 'UTF_8' }, sleep() {}
    },
    HtmlService: { createHtmlOutputFromFile: name => ({ getContent: () => fs.readFileSync(opts.repo + '/' + name + '.html', 'utf8') }),
      // Runs the <?!= … ?> scriptlets like Apps Script: names set on the template are visible to them.
      createTemplateFromFile: name => { const t = { evaluate: () => {
        const own = Object.keys(t).filter(k => k !== 'evaluate');
        return ctx.HtmlService.createHtmlOutput(fs.readFileSync(opts.repo + '/' + name + '.html', 'utf8').replace(/<\?!=([\s\S]*?)\?>/g, (m, code) => {
          ctx.__tpl = t; return String(vm.runInContext('(function(' + own.join(',') + '){return (' + code + ');}).apply(null, ' + JSON.stringify(own) + '.map(function(k){return __tpl[k];}))', ctx)); }));
      } }; return t; },
      createHtmlOutput: html => { const o = { getContent: () => html, setTitle: () => o, setFaviconUrl: () => o, addMetaTag: () => o }; return o; } },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    Session: { getScriptTimeZone: () => 'Asia/Bangkok', getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => '' }) },
    ContentService: { MimeType: { TEXT: 'TEXT', JSON: 'JSON' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    MailApp: { sendEmail() {}, getRemainingDailyQuota: () => 100 }, DriveApp: {}, UrlFetchApp: { fetch() { throw new Error('offline'); } }
  };
  props.SPREADSHEET_ID = 'DB';
  if (opts.withSource) props.SOURCE_SPREADSHEET_ID = 'SRC';
  vm.createContext(ctx);
  const code = fs.readFileSync(opts.repo + '/Code.gs', 'utf8').replace(/^\uFEFF/, '');
  vm.runInContext(code + '\n;globalThis.__names = 1;', ctx, { filename: 'Code.gs' });
  if (opts.withHub !== false) vm.runInContext(fs.readFileSync(opts.repo + '/AceHub.gs', 'utf8'), ctx, { filename: 'AceHub.gs' });
  if (opts.withHub !== false && opts.withSchedule !== false && fs.existsSync(opts.repo + '/AceSchedule.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceSchedule.gs', 'utf8'), ctx, { filename: 'AceSchedule.gs' });
  if (opts.withHub !== false && opts.withWork !== false && fs.existsSync(opts.repo + '/AceWork.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceWork.gs', 'utf8'), ctx, { filename: 'AceWork.gs' });
  if (opts.withHub !== false && opts.withPay !== false && fs.existsSync(opts.repo + '/AcePay.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AcePay.gs', 'utf8'), ctx, { filename: 'AcePay.gs' });
  if (opts.withHub !== false && opts.withLine !== false && fs.existsSync(opts.repo + '/AceLine.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceLine.gs', 'utf8'), ctx, { filename: 'AceLine.gs' });
  if (opts.withHub !== false && opts.withOps !== false && fs.existsSync(opts.repo + '/AceOps.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceOps.gs', 'utf8'), ctx, { filename: 'AceOps.gs' });
  if (opts.withHub !== false && opts.withLine !== false && opts.withOps !== false && opts.withApply !== false && fs.existsSync(opts.repo + '/AceApply.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceApply.gs', 'utf8'), ctx, { filename: 'AceApply.gs' });
  if (fs.existsSync(opts.repo + '/AceShortLink.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceShortLink.gs', 'utf8'), ctx, { filename: 'AceShortLink.gs' });
  if (fs.existsSync(opts.repo + '/AceDataSync.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceDataSync.gs', 'utf8'), ctx, { filename: 'AceDataSync.gs' });
  if (fs.existsSync(opts.repo + '/AceConnectEdit.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceConnectEdit.gs', 'utf8'), ctx, { filename: 'AceConnectEdit.gs' });
  if (fs.existsSync(opts.repo + '/AceHr.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceHr.gs', 'utf8'), ctx, { filename: 'AceHr.gs' });
  if (fs.existsSync(opts.repo + '/AceHrDesk.gs')) vm.runInContext(fs.readFileSync(opts.repo + '/AceHrDesk.gs', 'utf8'), ctx, { filename: 'AceHrDesk.gs' });
  const addBook = id => { books[id] = books[id] || new Spreadsheet(id); return books[id]; };
  return { ctx, db, src, props, cache, Sheet, addBook };
}

function adminSession(env, username, role) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  env.cache['AUTH_SESSION_' + token] = JSON.stringify({ sessionId: 's' + username, userType: 'Admin', username, name: username, role: role || 'Super Admin', issuedAt: Date.now() });
  return { sessionToken: token, userType: 'Admin', username, name: username, role: role || 'Super Admin' };
}

function employeeSession(env, stgeName, team, employeeId, role) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  env.cache['AUTH_SESSION_' + token] = JSON.stringify({ sessionId: 'e' + stgeName, userType: 'Employee', username: stgeName, name: stgeName, stgeName, employeeId: employeeId || '', team: team || '', role: role || 'VJ', issuedAt: Date.now() });
  return { sessionToken: token, userType: 'Employee', stgeName, team, employeeId };
}

module.exports = { makeEnv, adminSession, employeeSession, Sheet };
