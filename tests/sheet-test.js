// Tests google-sheet/Code.gs against a fake Google Sheet in memory. No install needed: `node tests/sheet-test.js`.
// Checks that the sheet (the master copy) gets the same numbers as the app for undo, count reasons and box counts.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ---- a tiny in-memory SpreadsheetApp: just what Code.gs uses ----
function makeSheet(name) {
  const data = []; // rows of values, row 1 = header
  // like Google Sheets: text made only of digits becomes a number (its leading zeros are lost), unless the column is plain text ('@')
  const text = new Set(), conv = (v, col) => (typeof v === 'string' && /^\d{1,15}$/.test(v) && !text.has(col) ? Number(v) : v);
  const sh = {
    name, data, text,
    getLastRow: () => { let k = data.length; while (k > 0 && (data[k - 1] || []).every((v) => v === '' || v == null)) k--; return k; }, // like Sheets: last row with content
    getMaxRows: () => 100000,
    getLastColumn: () => data.reduce((a, r) => Math.max(a, r.length), 0),
    appendRow: (row) => { data.length = sh.getLastRow(); data.push(row.map((v, j) => conv(v, j + 1))); },
    deleteRow: (n) => { data.splice(n - 1, 1); },
    setFrozenRows: () => {},
    setName: (n) => { delete sheets[sh.name]; sh.name = n; sheets[n] = sh; },
    getRange: (r, c, nr, nc) => {
      nr = nr || 1; nc = nc || 1;
      const rng = {
        getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = data[r - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) o.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]); out.push(o); } return out; },
        getDisplayValues: () => rng.getValues().map((row) => row.map((v) => (v == null ? '' : String(v)))),
        setValues: (v) => { for (let i = 0; i < nr; i++) { while (data.length < r + i) data.push([]); for (let j = 0; j < nc; j++) data[r - 1 + i][c - 1 + j] = conv(v[i][j], c + j); } return rng; },
        setNumberFormat: (f) => { for (let j = 0; j < nc; j++) if (f === '@') text.add(c + j); else text.delete(c + j); return rng; },
        setValue: (v) => rng.setValues([[v]]),
        setFontWeight: () => rng,
        clearContent: () => { for (let i = 0; i < nr; i++) { const row = data[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = ''; } return rng; },
      };
      return rng;
    },
  };
  return sh;
}
const sheets = {};
const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) };
// the team's own order sheet (custom sizes, version 17): another spreadsheet, opened by its ID
const ORDER_ID = '1testOrderSheetId0123456789abcdef', orderTabs = {};
const orderSS = { getSheetByName: (n) => orderTabs[n] || null };
const crypto = require('crypto');
const props = {}, triggers = [], cache = {};
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: (id) => { if (id !== ORDER_ID) throw new Error('no access'); return orderSS; } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, str) => [...crypto.createHash('sha256').update(str, 'utf8').digest()],
    computeHmacSha256Signature: (v, k) => [...crypto.createHmac('sha256', k).update(v, 'utf8').digest()],
    base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    formatDate: (d, tz, f) => { const x = new Date(d.getTime() + 5.5 * 36e5).toISOString(); return f.replace('yyyy', x.slice(0, 4)).replace('MM', x.slice(5, 7)).replace('dd', x.slice(8, 10)).replace('HH', x.slice(11, 13)).replace('mm', x.slice(14, 16)).replace('ss', x.slice(17, 19)); },
  },
  ContentService: { createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ScriptApp: { getProjectTriggers: () => triggers, newTrigger: (fn) => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }) }) }) }) },
  Date, JSON, Math, Number, String, Object,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'google-sheet', 'Code.gs'), 'utf8'), ctx);
ctx.setup();
// the Workers tab as the owner has it: badge, name, main step, level, active, and a PIN typed in "New PIN"
sheets.Workers.data.push(['EMP-06', 'Test Picker', 'Racks & dispatch', 'Manager', 'Yes', 1234]);
sheets.Workers.data.push(['EMP-07', 'Test Stitcher', 'Stitching', 'Worker', 'Yes', 1234]);
sheets.Workers.data.push(['EMP-00', 'Owner', 'Owner', 'Admin', 'Yes', 1234]);
sheets.Workers.data.push(['EMP-09', 'Left Company', 'Packing', 'Worker', 'No', 1234]);

let failed = 0, n = 0;
function expect(name, ok) { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name); }
function call(body) { return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text); }
function login(badge, pin) { return call({ action: 'login', badge, pin }); }
function get(t) { return JSON.parse(ctx.doGet({ parameter: { t } }).text); }

// ---- sign-in ----
let r = get('');
expect('no sign-in: doGet gives nothing but the version', !r.ok && r.auth && r.v === 31 && !r.stock && !r.workers);
r = call({ events: [{ id: 'x0', type: 'OUT', net: 'DN-185x90-BK', qty: 1 }] });
expect('no sign-in: a scan is refused', !r.ok && r.auth && sheets.Scans.data.length === 1);
r = call({ key: 'change-me', events: [{ id: 'x0', type: 'OUT', net: 'DN-185x90-BK', qty: 1 }] });
expect('the old access key no longer opens anything', !r.ok && r.auth);
const T = login('EMP-06', '1234');
expect('right PIN signs in and says name and level', T.ok && T.me.name === 'Test Picker' && T.me.level === 'Manager' && /^EMP-06\.\d+\./.test(T.token));
expect('signed in for 30 days', Math.abs(T.exp - Date.now() - 30 * 864e5) < 60000);
expect('the typed PIN is gone from the sheet, only a hash is kept', sheets.Workers.data.every((w, i) => i === 0 || (w[5] === '' && String(w[6]).length > 20 && String(w[6]) !== '1234')));
expect('employee number can be typed as 6, emp6 or EMP-06', login('6', '1234').ok && login('emp6', '1234').ok);
expect('a PIN the sheet turned into a number still works (0123)', (() => { sheets.Workers.data[3][5] = 123; return login('EMP-00', '0123').ok; })());
sheets.Workers.data[3][5] = 1234;
expect('wrong PIN: refused, says tries left', (() => { const x = login('EMP-07', '9999'); return !x.ok && /4 tries left/.test(x.error); })());
expect('unknown employee: same message, no hint', (() => { const x = login('EMP-55', '1234'); return !x.ok && /Wrong employee number or PIN\.$/.test(x.error); })());
expect('a person marked Active = No cannot sign in', !login('EMP-09', '1234').ok);
for (let i = 0; i < 4; i++) login('EMP-07', '0000');
expect('5 wrong PINs lock the badge, even the right PIN is refused then', (() => { const x = login('EMP-07', '1234'); return !x.ok && x.locked; })());
const A = login('EMP-00', '1234');
expect('admin unlocks and the worker can sign in again', call({ action: 'admin', t: A.token, person: { id: 'EMP-07', unlock: true } }).ok && login('EMP-07', '1234').ok);
const W = login('EMP-07', '1234');
expect('a forged token is refused', !get('EMP-06.' + (Date.now() + 1e9) + '.abc').ok && !get(W.token.replace('EMP-07', 'EMP-06')).ok);
expect('an expired token is refused', (() => { const p = W.token.split('.'); return !get(p[0] + '.' + (Date.now() - 1000) + '.' + p[2]).ok; })());

// ---- levels ----
let s0 = get(W.token);
expect('worker: reads stock and boxes, no sales rates, no PIN data', s0.ok && s0.me.level === 'Worker' && s0.stock && Object.keys(s0.rates).length === 0 && !JSON.stringify(s0).includes(sheets.Workers.data[1][6]) && s0.workers.every((w) => w.level === undefined));
expect('worker list leaves out people who left', !s0.workers.some((w) => w.id === 'EMP-09'));
r = call({ t: W.token, events: [{ id: 'w1', type: 'RETURN', net: 'DN-185x90-BK', qty: 2, who: 'EMP-06' }, { id: 'w2', type: 'COUNT', net: 'DN-185x90-BK', qty: 99 }, { id: 'w3', type: 'BATCH', wo: 'WO-0100', net: 'DN-185x90-BK', qty: 5 }, { id: 'w4', type: 'WORKER', who: 'EMP-07', name: 'Boss', role: 'x' }] });
expect('worker: return saved, count, batch label and worker change refused', r.ok && r.saved.length === 4 && r.refused.map((x) => x.id).join() === 'w2,w3,w4' && get(W.token).stock['DN-185x90-BK'] === 2);
expect('the name on a scan is the person signed in, not what the phone says', sheets.Scans.data.find((x) => x[0] === 'w1')[3] === 'EMP-07');
r = call({ t: T.token, events: [{ id: 'm1', type: 'COUNT', net: 'DN-185x90-BK', qty: 0, reason: 'Counted wrong before' }] });
expect('manager: count saved', r.ok && !r.refused.length && get(T.token).stock['DN-185x90-BK'] === 0);
r = call({ t: W.token, events: [{ id: 'w5', type: 'UNDO', undoes: 'm1', reason: 'Wrong number', net: 'DN-185x90-BK', stock: { 'DN-185x90-BK': 2 } }] });
expect('worker cannot undo someone else\'s scan', r.refused.length === 1 && get(T.token).stock['DN-185x90-BK'] === 0);
expect('manager sees all scans, worker only their own', get(T.token).log.length > get(W.token).log.length && get(W.token).log.every((e) => e.who === 'EMP-07'));
expect('only admin changes people', !call({ action: 'admin', t: T.token, person: { id: 'EMP-07', level: 'Admin' } }).ok);
expect('admin sees level, active, PIN set and lock for each person', get(A.token).workers.some((w) => w.id === 'EMP-09' && w.active === false && w.pin === true));
expect('admin adds a person', call({ action: 'admin', t: A.token, person: { id: '80', name: 'New Person', role: 'Cutting' } }).ok && sheets.Workers.data.some((w) => w[0] === 'EMP-80' && w[3] === 'Worker'));
expect('new person without PIN cannot sign in', /No PIN/.test(login('EMP-80', '1234').error));
expect('admin sets a PIN, the person signs in with it', call({ action: 'admin', t: A.token, person: { id: 'EMP-80', pin: '4821' } }).ok && login('EMP-80', '4821').ok);
expect('a new PIN signs that person out on every phone', call({ action: 'admin', t: A.token, person: { id: 'EMP-07', pin: '5555' } }).ok && !get(W.token).ok && login('EMP-07', '5555').ok);
expect('switching a person off signs them out at once', (() => { const t = login('EMP-80', '4821').token; call({ action: 'admin', t: A.token, person: { id: 'EMP-80', active: false } }); return !get(t).ok; })());
expect('admin cannot remove their own admin access', !call({ action: 'admin', t: A.token, person: { id: 'EMP-00', level: 'Worker' } }).ok);
expect('a bad PIN in New PIN is flagged, not saved', (() => { sheets.Workers.data[2][5] = '12a'; get(A.token); return sheets.Workers.data[2][5] === 'PIN must be 4 digits' && login('EMP-07', '5555').ok; })());
sheets.Workers.data[2][5] = '';

// ---- the scan rules below run as the manager ----
function post(events) {
  const r = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ t: T.token, station: 'Test', events: events.map((e) => Object.assign({ id: 'ev' + (++n), t: '2026-11-11T09:00:00.000Z', who: 'EMP-06' }, e)) }) } }).text);
  if (!r.ok) throw new Error(r.error);
  if (r.refused.length) throw new Error('refused: ' + JSON.stringify(r.refused));
}
function state() { return get(T.token); }
post([{ type: 'COUNT', net: 'DN-185x90-BK', qty: 0, reason: 'Opening count' }]);
const NET = 'DN-185x90-BK', PICK = 'AR-C4-R3';

// old sheets: setup() adds the new Reason column title
expect('Scans tab has the Reason column', sheets.Scans.data[0][13] === 'Reason');
expect('doGet says version 31', state().v === 31);
expect('setup installs one daily snapshot trigger', triggers.length === 1 && triggers[0].getHandlerFunction() === 'dailySnapshot' && (ctx.setup(), triggers.length === 1));
expect('a version 7 sheet: the Put away tab is renamed In boxes, rows kept', (() => {
  sheets['In boxes'].data.push(['AL-C1-R1', 'DN-185x90-BK', '', 3]); sheets['In boxes'].setName('Put away'); ctx.setup();
  const ok = !!sheets['In boxes'] && !sheets['Put away'] && sheets['In boxes'].data.length === 2;
  sheets['In boxes'].data.splice(1); return ok;
})());

// batch: label, two steps, a reject, then undo the last step
post([{ type: 'BATCH', wo: 'WO-0001', net: NET, qty: 20 }]);
post([{ type: 'STAGE', stage: 1, wo: 'WO-0001', net: NET, qty: 20 }]);
post([{ id: 'stage2', type: 'STAGE', stage: 2, wo: 'WO-0001', net: NET, qty: 20 }, { type: 'ADJUST', wo: 'WO-0001', net: NET, qty: 18, rej: 2 }]);
let b = sheets.Batches.data[1];
expect('batch at step 2 with 18 good and 2 rejected', b[6] === 2 && b[4] === 18 && b[22] === 2);
post([{ type: 'UNDO', undoes: 'stage2', reason: 'Scanned twice', note: 'Undo', batch: { wo: 'WO-0001', stage: 1, good: 20, loc: '', rej: 2 }, stock: {} }]);
b = sheets.Batches.data[1];
expect('undo step: back to step 1, 20 good, 0 rejected, step 2 name cleared', b[6] === 1 && b[4] === 20 && b[22] === 0 && b[12] === '' && b[13] === '');
expect('undone scan is marked UNDONE in Scans', sheets.Scans.data.some((r) => r[0] === 'stage2' && / · UNDONE/.test(r[11])));
expect('undo row keeps its reason', sheets.Scans.data.some((r) => r[2] === 'UNDO' && r[13] === 'Scanned twice'));

// rack-in to a box, then undo: stock, batch and box all go back
post([{ type: 'STAGE', stage: 2, wo: 'WO-0001', net: NET, qty: 20 }, { type: 'STAGE', stage: 3, wo: 'WO-0001', net: NET, qty: 20 }, { type: 'STAGE', stage: 4, wo: 'WO-0001', net: NET, qty: 20 }, { type: 'STAGE', stage: 5, wo: 'WO-0001', net: NET, qty: 20 }]);
post([{ id: 'in1', type: 'IN', wo: 'WO-0001', net: NET, qty: 20, loc: PICK, made: '2026-11-01T08:00:00.000Z' }]);
let s = state();
expect('rack-in: stock 20, box full, batch on rack', s.stock[NET] === 20 && s.boxes[PICK].state === 'full' && s.batches[0].stage === 6);
post([{ type: 'UNDO', undoes: 'in1', reason: 'Wrong box', net: NET, stock: { [NET]: -20 }, batch: { wo: 'WO-0001', stage: 5, good: 20, loc: '', rej: 0 }, boxes: { [PICK]: null } }]);
s = state();
expect('undo rack-in: stock 0, box row gone, batch back at Packing with no box', s.stock[NET] === 0 && !s.boxes[PICK] && s.batches[0].stage === 5 && !s.batches[0].loc && !s.batches[0].steps[5].by);

// count with a reason, and undo it
post([{ type: 'RETURN', net: NET, qty: 10 }]);
post([{ id: 'c1', type: 'COUNT', net: NET, qty: 7, reason: 'Picked without scanning', note: 'Counted (was 10) · reason: Picked without scanning' }]);
expect('count sets stock and saves the reason', state().stock[NET] === 7 && sheets.Scans.data.some((r) => r[0] === 'c1' && r[13] === 'Picked without scanning'));
post([{ type: 'UNDO', undoes: 'c1', reason: 'Wrong number', net: NET, stock: { [NET]: 3 } }]);
expect('undo count: stock back to 10', state().stock[NET] === 10);

// box count: rows per box + net, a recount replaces, undo removes, apply clears
post([{ type: 'BOXCOUNT', loc: PICK, net: NET, netName: '185x90 Black', qty: 18 }, { type: 'BOXCOUNT', loc: '2F', net: NET, qty: 5 }, { type: 'BOXCOUNT', loc: 'AR-C4-R1', net: 'DN-185x100-BK', qty: 4 }]);
post([{ type: 'BOXCOUNT', loc: PICK, net: NET, qty: 17 }]);
s = state();
expect('box count: 3 rows, recount replaced 18 with 17', s.counts.length === 3 && s.counts.find((c) => c.box === PICK).qty === 17 && sheets.Counts.data.find((r) => r[0] === PICK)[2] === '185x90 Black');
post([{ type: 'UNDO', undoes: 'x', reason: 'Wrong number', stock: {}, counts: { 'AR-C4-R1|DN-185x100-BK': null } }]);
post([{ type: 'UNDO', undoes: 'y', reason: 'Wrong number', stock: {}, counts: { [PICK + '|' + NET]: { box: PICK, net: NET, qty: 18 } } }]);
s = state();
expect('undo box count: new box removed, recount back to 18', s.counts.length === 2 && s.counts.find((c) => c.box === PICK).qty === 18);
post([{ type: 'COUNT', net: NET, qty: 23, reason: 'Opening count' }, { type: 'EMPTY', loc: 'AR-C4-R6' }, { type: 'BOXSET', loc: PICK, state: 'full', net: NET }, { type: 'COUNTDONE', keys: [PICK + '|' + NET, '2F|' + NET] }]);
s = state();
expect('apply: stock 23, counts cleared, backup empty, pick box full', s.stock[NET] === 23 && s.counts.length === 0 && s.boxes['AR-C4-R6'].state === 'empty' && s.boxes[PICK].state === 'full');

// rack-in to TOP (extra stock on top of the racks) changes stock but makes no box row
post([{ type: 'BATCH', wo: 'WO-0009', net: NET, qty: 10 }, { type: 'IN', wo: 'WO-0009', net: NET, qty: 10, loc: 'TOP' }]);
s = state();
expect('rack-in to TOP: stock 33, no TOP box row', s.stock[NET] === 33 && !s.boxes.TOP);
post([{ type: 'OUT', net: NET, qty: 10 }]);

// the same event sent twice (phone retry) is applied once
post([{ id: 'dup', type: 'OUT', net: NET, qty: 3 }]);
post([{ id: 'dup', type: 'OUT', net: NET, qty: 3 }]);
expect('a repeated event is applied once', state().stock[NET] === 20);

// put away (version 7): stock goes up at once, the Put away tab keeps the number per box, adds from two phones add up,
// undo takes only its own nets back off (stock and box number)
const PN = 'DN-190x95-BK';
const before = state().stock[PN] || 0;
post([{ type: 'BOXADD', loc: 'AL-C3-R2', net: PN, netName: '190x95 Black', qty: 1 }]);
post([{ type: 'BOXADD', loc: 'AL-C3-R2', net: PN, qty: 4 }, { type: 'BOXADD', loc: 'TOP', net: PN, qty: 3 }]);
s = state();
const c = (box) => (s.shelf.find((x) => x.box === box && x.net === PN) || {}).qty;
expect('put away: 1 + 4 in the box = 5, 3 on top', c('AL-C3-R2') === 5 && c('TOP') === 3);
expect('put away: stock goes up straight away (+8), no Apply needed', s.stock[PN] === before + 8);
expect('put away does not touch the box count list', !s.counts.some((x) => x.net === PN));
post([{ type: 'UNDO', undoes: 'z', reason: 'Wrong number', net: PN, stock: { [PN]: -7 }, putAdd: { 'AL-C3-R2|DN-190x95-BK': { add: -4, drop: false }, 'TOP|DN-190x95-BK': { add: -3, drop: true } } }]);
s = state();
expect('undo put away: box back to 1, the new TOP row is gone, stock back to +1', c('AL-C3-R2') === 1 && c('TOP') === undefined && s.stock[PN] === before + 1);
post([{ type: 'EMPTY', loc: 'AL-C4-R2' }]);
post([{ type: 'BOXADD', loc: 'AL-C4-R2', net: 'DN-190x95-BN', boxNet: 'DN-190x95-BN', qty: 2 }]);
expect('put away into an empty box marks it as having nets again', state().boxes['AL-C4-R2'].state === 'full');

// ---- number per box (version 8): picks take off, rack-in and returns add, a manager sets a box, box count Apply sets it ----
const BX = 'DN-195x95-BK';
const inb = (box, net) => { const x = get(T.token).shelf.find((y) => y.box === box && y.net === net); return x ? x.qty : undefined; };
post([{ type: 'BOXADD', loc: 'AL-C5-R3', net: BX, qty: 10 }]);
const bx0 = state().stock[BX];
post([{ type: 'OUT', net: BX, qty: 3, loc: 'AL-C5-R3' }]);
expect('a pick from a box takes it off that box and the total', inb('AL-C5-R3', BX) === 7 && state().stock[BX] === bx0 - 3);
post([{ type: 'OUT', net: BX, qty: 9, loc: 'AL-C5-R3' }]);
expect('a box number never goes below 0', inb('AL-C5-R3', BX) === 0);
post([{ type: 'RETURN', net: BX, qty: 2, loc: 'AL-C5-R3' }]);
expect('a return to a box adds to it', inb('AL-C5-R3', BX) === 2);
const sBefore = state().stock[BX];
post([{ type: 'BOXQTY', net: BX, loc: 'AL-C5-R3', qty: 12, reason: 'Found extra nets' }]);
expect('manager sets a box 2 → 12: box 12, total +10, logged with reason', inb('AL-C5-R3', BX) === 12 && state().stock[BX] === sBefore + 10 && /Box change: AL-C5-R3 2 → 12 · reason: Found extra nets/.test(sheets.Scans.data[sheets.Scans.data.length - 1][11]));
post([{ type: 'BOXQTY', net: BX, loc: 'TOP', qty: 4, reason: 'Opening count', upload: 'UP-1' }]);
expect('Excel upload row for TOP: 4 on top, total +4, logged as Excel upload', inb('TOP', BX) === 4 && state().stock[BX] === sBefore + 14 && /Excel upload UP-1/.test(sheets.Scans.data[sheets.Scans.data.length - 1][11]));
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'wq1', type: 'BOXQTY', net: BX, loc: 'AL-C5-R3', qty: 50, reason: 'x', t: '2026-11-11T09:00:00.000Z' }] });
expect('a worker cannot set a box number', r.refused.length === 1 && inb('AL-C5-R3', BX) === 12);
post([{ type: 'BOXQTY', net: BX, loc: 'AL-C5-R3', qty: 0, reason: 'Counted wrong before', boxState: 'empty' }]);
expect('setting an own box to 0 marks it empty (refill list)', state().boxes['AL-C5-R3'].state === 'empty');
post([{ type: 'BOXCOUNT', loc: 'AL-C5-R3', net: BX, qty: 9 }, { type: 'COUNTDONE', keys: ['AL-C5-R3|' + BX] }]);
expect('box count Apply makes the counted number the box number', inb('AL-C5-R3', BX) === 9 && !state().counts.some((x) => x.net === BX));

// ---- pick lists (version 9): Final takes the whole list off stock once; picks only tick lines and take nets off the box ----
const PK = 'DN-200x90-GR', PK2 = 'DN-200x90-BK', PB = 'BL-C3-R3';
post([{ type: 'BOXADD', loc: PB, net: PK, qty: 10 }, { type: 'BOXADD', loc: 'TOP', net: PK2, qty: 25 }]);
const pk0 = state().stock[PK], pk20 = state().stock[PK2];
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'plw', type: 'PICKLIST', list: 'PL-W', lines: [{ net: PK, qty: 2 }], t: new Date().toISOString() }] });
expect('a worker cannot make a pick list final', r.refused.length === 1 && state().stock[PK] === pk0);
post([{ id: 'pl1', type: 'PICKLIST', list: 'PL-1', t: new Date().toISOString(), lines: [{ net: PK, netName: '200x90 Grey', qty: 3 }, { net: PK2, qty: 5 }] }]);
s = state();
expect('Final: the whole list comes off stock at once', s.stock[PK] === pk0 - 3 && s.stock[PK2] === pk20 - 5);
expect('Final: the read gives the open list and what went out today', s.picks.filter((x) => x.list === 'PL-1').length === 2 && s.picks.every((x) => x.picked === 0 && x.state === 'open') && s.outToday[PK] === 3);
post([{ id: 'pl1b', type: 'PICKLIST', list: 'PL-1', lines: [{ net: PK, qty: 3 }] }]);
expect('the same list sent again never comes off stock twice', state().stock[PK] === pk0 - 3);
post([{ id: 'pk1', type: 'PICKED', list: 'PL-1', net: PK, qty: 3, loc: PB }]);
s = state();
expect('picker picks the line: ticked, taken off the box, stock not touched again', s.stock[PK] === pk0 - 3 && inb(PB, PK) === 7 && s.picks.find((x) => x.net === PK).picked === 3);
post([{ id: 'pku', type: 'UNDO', undoes: 'pk1', reason: 'Wrong number', net: PK, stock: {}, putAdd: { [PB + '|' + PK]: { add: 3, drop: false } }, picks: { ['PL-1|' + PK]: -3 } }]);
expect('undo of a pick: line not ticked, nets back in the box, stock unchanged', inb(PB, PK) === 10 && state().picks.find((x) => x.net === PK).picked === 0 && state().stock[PK] === pk0 - 3);
post([{ id: 'pk2', type: 'PICKED', list: 'PL-1', net: PK, qty: 3, loc: PB }, { id: 'pk3', type: 'PICKED', list: 'PL-1', net: PK2, qty: 2, loc: 'TOP' }]);
post([{ id: 'pb1', type: 'PICKBACK', list: 'PL-1', net: PK2, qty: 3, restock: true }]);
s = state();
expect('nets not picked go back to stock and off the list; the list is done', s.stock[PK2] === pk20 - 2 && s.picks.filter((x) => x.list === 'PL-1').every((x) => x.state === 'done') && s.picks.find((x) => x.net === PK2).qty === 2);
post([{ id: 'pl2', type: 'PICKLIST', list: 'PL-2', lines: [{ net: PK, qty: 1 }] }, { id: 'pb2', type: 'PICKBACK', list: 'PL-2', net: PK, qty: 1, restock: false }]);
expect('not on the shelf: off the list, stock stays down', state().stock[PK] === pk0 - 4 && state().picks.find((x) => x.list === 'PL-2').state === 'done');

// ---- pick lists version 11: numbers per day, Final also off the boxes, "don't remove", undo Final, picking done ----
const PQ = 'DN-205x90-BR', PQB = 'CR-C2-R3', PQ2 = 'DN-205x90-BK';
post([{ type: 'BOXADD', loc: PQB, net: PQ, qty: 6 }, { type: 'BOXADD', loc: 'TOP', net: PQ, qty: 25 }, { type: 'BOXADD', loc: 'CR-C1-R3', net: PQ2, qty: 4 }]);
const pq0 = state().stock[PQ], pq20 = state().stock[PQ2];
post([{ id: 'pl3', type: 'PICKLIST', list: 'PL-3', boxes: true, t: new Date().toISOString(), t: new Date().toISOString(), lines: [{ net: PQ, qty: 8, note: 'Bring 2 down from the top first', from: [[PQB, 6], ['TOP', 2]] }] }]);
s = state();
const l3 = s.picks.find((x) => x.list === 'PL-3');
expect('Yes: off stock AND off the boxes at Final (6 from the box, 2 from the top)', s.stock[PQ] === pq0 - 8 && inb(PQB, PQ) === 0 && inb('TOP', PQ) === 23 && l3.boxed && l3.from.length === 2);
expect('lists get a number for the day (#2 after PL-1 today) and keep their note', l3.no === 2 && l3.note === 'Bring 2 down from the top first');
post([{ id: 'pk4', type: 'PICKED', list: 'PL-3', net: PQ, qty: 1 }]);
expect('a pick of a list that is already off the box only ticks it', inb(PQB, PQ) === 0 && state().stock[PQ] === pq0 - 8 && state().picks.find((x) => x.list === 'PL-3').picked === 1);
post([{ id: 'pu1', type: 'PICKUNDO', list: 'PL-3' }]);
expect('undo Final refused once something was picked', state().stock[PQ] === pq0 - 8 && state().picks.some((x) => x.list === 'PL-3'));
post([{ id: 'pk4u', type: 'UNDO', undoes: 'pk4', reason: 'Wrong number', net: PQ, stock: {}, picks: { ['PL-3|' + PQ]: -1 } }]);
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'puw', type: 'PICKUNDO', list: 'PL-3', t: new Date().toISOString() }] });
expect('a worker cannot undo Final', r.refused.length === 1);
post([{ id: 'pu2', type: 'PICKUNDO', list: 'PL-3' }]);
s = state();
expect('manager undoes Final: stock back, nets back in the box and on top, list gone from the read', s.stock[PQ] === pq0 && inb(PQB, PQ) === 6 && inb('TOP', PQ) === 25 && !s.picks.some((x) => x.list === 'PL-3') && !s.outToday[PQ]);
post([{ id: 'pl4', type: 'PICKLIST', list: 'PL-4', boxes: true, t: new Date().toISOString(), lines: [{ net: PQ, qty: 1, from: [[PQB, 1]] }] }]);
expect('after an undo the next list takes the free number again (#2)', state().picks.find((x) => x.list === 'PL-4').no === 2);
post([{ id: 'pb4', type: 'PICKBACK', list: 'PL-4', net: PQ, qty: 1, restock: true, backTo: PQB }]);
expect('not picked, back to stock: back in its box too', state().stock[PQ] === pq0 && inb(PQB, PQ) === 6);
post([{ id: 'pl5', type: 'PICKLIST', list: 'PL-5', keep: true, t: new Date().toISOString(), lines: [{ net: PQ2, qty: 2 }] }]);
s = state();
const l5 = s.picks.find((x) => x.list === 'PL-5');
expect("No, don't remove: the list is made and numbered, stock and box stay", l5 && l5.keep && l5.no === 3 && s.stock[PQ2] === pq20 && inb('CR-C1-R3', PQ2) === 4 && !s.outToday[PQ2]);
post([{ id: 'po5', type: 'OUT', net: PQ2, qty: 2, loc: 'CR-C1-R3' }, { id: 'pk5', type: 'PICKED', list: 'PL-5', net: PQ2, qty: 2 }]);
s = state();
expect('on a kept list the OUT takes it off stock and the box, and ticks the list', s.stock[PQ2] === pq20 - 2 && inb('CR-C1-R3', PQ2) === 2 && s.picks.find((x) => x.list === 'PL-5').state === 'done');
const st5 = JSON.stringify([s.stock, s.shelf]);
post([{ id: 'pd5', type: 'PICKDONE', list: 'PL-5', qty: 2, short: [] }]);
s = state();
expect('picking done: who and when on the list, no number changes', s.picks.find((x) => x.list === 'PL-5').doneBy === 'Test Picker' && !!s.picks.find((x) => x.list === 'PL-5').doneAt && JSON.stringify([s.stock, s.shelf]) === st5);

// ---- version 16: Picking done closes a list, delete a list any time, manager undo from the Scan log, IN from the top, remove a recount ----
const PV = 'DN-205x95-BK', PVB = 'CR-C4-R4';
post([{ type: 'BOXADD', loc: PVB, net: PV, qty: 10 }, { type: 'BOXADD', loc: 'TOP', net: PV, qty: 50 }]);
const pv0 = state().stock[PV];
post([{ id: 'pl6', type: 'PICKLIST', list: 'PL-6', keep: true, t: new Date().toISOString(), lines: [{ net: PV, qty: 3 }] }]);
post([{ id: 'pd6', type: 'PICKDONE', list: 'PL-6', qty: 3, all: true, short: [], lines: [{ net: PV, qty: 3, from: [[PVB, 3]] }] }]);
s = state();
expect('v16 Picking done (all picked) on a "don\'t remove" list: closed, stock and box go down now', s.stock[PV] === pv0 - 3 && inb(PVB, PV) === 7 && s.picks.find((x) => x.list === 'PL-6').state === 'done' && s.picks.find((x) => x.list === 'PL-6').picked === 3);
post([{ id: 'pl7', type: 'PICKLIST', list: 'PL-7', boxes: true, t: new Date().toISOString(), lines: [{ net: PV, qty: 9, from: [[PVB, 7], ['TOP', 2]] }] }]);
post([{ id: 'pk7', type: 'PICKED', list: 'PL-7', net: PV, qty: 4 }]);
s = state();
expect('v16 list with box numbers: 9 off stock, 7 off the box and 2 off the top at Final', s.stock[PV] === pv0 - 12 && inb(PVB, PV) === 0 && inb('TOP', PV) === 48);
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'pdw', type: 'PICKDEL', list: 'PL-7', t: new Date().toISOString() }] });
expect('v16 a worker cannot delete a pick list', r.refused.length === 1 && state().picks.some((x) => x.list === 'PL-7'));
post([{ id: 'pdl7', type: 'PICKDEL', list: 'PL-7', reason: 'Test or mistake' }]);
s = state();
expect('v16 delete a list after picking started: the 5 not picked go back to stock and the box, the 4 picked stay off, list gone', s.stock[PV] === pv0 - 7 && inb(PVB, PV) === 5 && inb('TOP', PV) === 48 && !s.picks.some((x) => x.list === 'PL-7'));
post([{ id: 'pdl7b', type: 'PICKDEL', list: 'PL-7', reason: 'again' }]);
expect('v16 deleting the same list again changes nothing', state().stock[PV] === pv0 - 7);
post([{ id: 'mv1', type: 'MOVE', net: PV, qty: 3, from: 'TOP', loc: PVB, partAdd: [22], partDel: [] }]);
s = state();
const pvTop = s.shelf.find((y) => y.box === 'TOP' && y.net === PV);
expect('v16 IN from the top: box +3, top −3 (a full box opened: part box 22), total unchanged', inb(PVB, PV) === 8 && pvTop.qty === 45 && pvTop.parts.join() === '22' && s.stock[PV] === pv0 - 7);
post([{ id: 'mvu', type: 'UNDO', undoes: 'mv1', reason: 'Wrong box', net: PV, stock: {}, putAdd: { [PVB + '|' + PV]: { add: -3, drop: false }, ['TOP|' + PV]: { add: 3, drop: false } }, topParts: { [PV]: { add: [], del: [22] } } }]);
s = state();
expect('v16 undo of IN from the top: box and top back, total unchanged', inb(PVB, PV) === 5 && s.shelf.find((y) => y.box === 'TOP' && y.net === PV).qty === 48 && s.stock[PV] === pv0 - 7);
r = call({ t: T.token, events: [{ id: 'mvu2', type: 'UNDO', undoes: 'mv1', reason: 'Wrong box', net: PV, stock: {}, putAdd: { [PVB + '|' + PV]: { add: -3, drop: false } }, t: new Date().toISOString() }] });
expect('v16 a scan already undone cannot be undone again', r.refused.length === 1 && inb(PVB, PV) === 5);
post([{ id: 'bx16', type: 'BOXADD', loc: PVB, net: PV, qty: 2 }]);
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'bx16w', type: 'UNDO', undoes: 'bx16', reason: 'Wrong box', net: PV, stock: { [PV]: -2 }, putAdd: { [PVB + '|' + PV]: { add: -2, drop: false } }, t: new Date().toISOString() }] });
expect('v16 a worker cannot undo someone else\'s scan', r.refused.length === 1 && inb(PVB, PV) === 7);
post([{ id: 'bx16u', type: 'UNDO', undoes: 'bx16', reason: 'Wrong number', net: PV, stock: { [PV]: -2 }, putAdd: { [PVB + '|' + PV]: { add: -2, drop: false } } }]);
expect('v16 a manager undoes any scan from the Scan log', inb(PVB, PV) === 5 && state().stock[PV] === pv0 - 7);
post([{ type: 'BOXCOUNT', loc: PVB, net: PV, qty: 99 }]);
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'cdw', type: 'COUNTDROP', keys: [PVB + '|' + PV], t: new Date().toISOString() }] });
expect('v16 a worker cannot remove a waiting recount', r.refused.length === 1 && state().counts.some((x) => x.net === PV));
post([{ id: 'cd1', type: 'COUNTDROP', net: PV, keys: [PVB + '|' + PV], reason: 'Counted wrong' }]);
expect('v16 remove a waiting recount: gone, the box number and stock stay', !state().counts.some((x) => x.net === PV) && inb(PVB, PV) === 5 && state().stock[PV] === pv0 - 7);

// ---- top of the racks as full boxes and part boxes (version 10) ----
const TN = 'DN-205x95-GR';
const topRow = () => (get(T.token).shelf.find((y) => y.box === 'TOP' && y.net === TN) || {});
post([{ type: 'BOXADD', loc: 'TOP', net: TN, qty: 50 }]);
expect('an old TOP number with no part boxes is all full boxes (50 = 2 full)', topRow().qty === 50 && !topRow().parts);
post([{ type: 'BOXADD', loc: 'TOP', net: TN, qty: 22, partAdd: [22] }, { type: 'BOXADD', loc: 'TOP', net: TN, qty: 14, partAdd: [14] }]);
expect('IN two part boxes on top: 86 = 2 full + part boxes 22 and 14', topRow().qty === 86 && topRow().parts.join() === '22,14');
const tn0 = state().stock[TN];
post([{ type: 'OUT', net: TN, qty: 22, loc: 'TOP', partDel: [22] }]);
expect('OUT the part box of 22: 64 on top, part box 14 left, stock −22', topRow().qty === 64 && topRow().parts.join() === '14' && state().stock[TN] === tn0 - 22);
post([{ type: 'OUT', net: TN, qty: 3, loc: 'TOP', partAdd: [22] }]);
expect('OUT 3 nets from a full box on top: that box becomes a part box of 22', topRow().qty === 61 && topRow().parts.join() === '14,22');
post([{ id: 'tu1', type: 'UNDO', undoes: 'x', reason: 'Wrong number', net: TN, stock: { [TN]: 3 }, putAdd: { ['TOP|' + TN]: { add: 3, drop: false } }, topParts: { [TN]: { add: [14], del: [14, 22] } } }]);
expect('undo that OUT: 64 on top, part box 14 again', topRow().qty === 64 && topRow().parts.join() === '14');
post([{ type: 'BOXQTY', net: TN, loc: 'TOP', qty: 25 * 20 + 9 + 11, parts: [9, 11], reason: 'Counted wrong before' }]);
expect('manager sets the top: 20 full + part boxes 9 and 11 = 520, total moves by +456', topRow().qty === 520 && topRow().parts.join() === '9,11' && state().stock[TN] === tn0 - 22 + 456 && /Box change: TOP 2 full \+ part 14 = 64 → 20 full \+ part 9, 11 = 520/.test(sheets.Scans.data[sheets.Scans.data.length - 1][11]));
post([{ type: 'BOXQTY', net: TN, loc: 'TOP', qty: 50000, reason: 'Opening count' }]);
expect('no limit on top: 50000 nets is saved, part boxes kept', topRow().qty === 50000 && topRow().parts.join() === '9,11');
post([{ type: 'OUT', net: TN, qty: 49995, loc: 'TOP' }]);
expect('when the top drops below the part boxes, they are fitted to the number on top', topRow().qty === 5 && !topRow().parts);
post([{ type: 'BOXCOUNT', loc: 'TOP', net: TN, qty: 47, parts: [22] }, { type: 'COUNTDONE', keys: ['TOP|' + TN] }]);
expect('box recount of the top with a part box, applied: 47 = 1 full + part 22', topRow().qty === 47 && topRow().parts.join() === '22');
r = call({ t: login('EMP-07', '5555').token, events: [{ id: 'wbc', type: 'BOXCOUNT', loc: 'AL-C1-R1', net: TN, qty: 3, t: '2026-11-11T09:00:00.000Z' }] });
expect('box recount is for managers: a worker\'s is refused', r.refused.length === 1);


// ---- door work orders (version 12): labels per net, Received then Done at every step, rack-in adds stock ----
{
  const WK = login('EMP-07', '5555').token;
  const as = (tok, events) => call({ t: tok, station: 'Test', events });
  // two days ago, 09:30 in India: a fixed date ran out once done orders older than 30 days stopped being read (23 Dec 2026)
  const B0 = new Date(Date.now() - 2 * 864e5), T0 = Date.UTC(B0.getUTCFullYear(), B0.getUTCMonth(), B0.getUTCDate(), 4, 0), DAY0 = new Date(T0).toISOString().slice(0, 10), MON0 = DAY0.slice(0, 7);
  const at = (min) => new Date(T0 + min * 60000).toISOString();
  const nets = () => sheets['WO nets'].data.slice(1).filter((x) => x[0]);
  const netRow = (code) => nets().find((x) => x[0] === code);
  const WN = 'DN-210x120-BK', WB = 'DN-210x120-BK';
  r = call({ action: 'wocreate', t: WK, req: 'rq0', orders: [{ net: WN, qty: 3 }] });
  expect('work orders: a worker without label printing today cannot make orders', !r.ok && /manager/.test(r.error));
  r = call({ action: 'wocreate', t: T.token, req: 'rq1', orders: [{ net: WN, netName: '210x120 Black', qty: 3, due: at(600) }, { net: 'DN-210x105-GR', qty: 2 }] });
  expect('manager makes 2 orders: WOMQD001 (3 nets) and WOMQD002 (2 nets), one row per net', r.ok && r.orders.map((o) => o.id).join() === 'WOMQD001,WOMQD002' && nets().length === 5 && !!netRow('WOMQD001-01/3') && !!netRow('WOMQD002-02/2'));
  r = call({ action: 'wocreate', t: T.token, req: 'rq1', orders: [{ net: WN, qty: 3 }, { net: 'DN-210x105-GR', qty: 2 }] });
  expect('the same request sent again (lost answer) gives the same orders, never twice', r.ok && r.again && r.orders.length === 2 && sheets['Work orders'].data.length === 3 && nets().length === 5);
  expect('an order has 1 to 1000 nets', !call({ action: 'wocreate', t: T.token, orders: [{ net: WN, qty: 1001 }] }).ok && !call({ action: 'wocreate', t: T.token, orders: [{ net: 'XX', qty: 2 }] }).ok);
  r = as(T.token, [{ id: 'rt1', type: 'WORIGHT', badge: 'EMP-07', on: true, t: at(0) }]);
  expect('manager gives label printing for today; the worker can then make an order (number counts up)', !r.refused.length && (() => { const x = call({ action: 'wocreate', t: WK, req: 'rq2', orders: [{ net: WN, qty: 1 }] }); return x.ok && x.orders[0].id === 'WOMQD003'; })());
  r = as(WK, [{ id: 'rt2', type: 'WORIGHT', badge: 'EMP-07', on: true, t: at(0) }]);
  expect('a worker cannot give label printing', r.refused.length === 1);
  // version 28: label printing with a timeline (owner 19 Dec 2026): today, 7 days, 1 month, 6 months; taken back any time
  const dk = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  expect('v28: given without days (old phone) = today only, the manager sees until today', get(T.token).wo.rights.untilIds['EMP-07'] === dk(0) && get(WK).wo.rights.until === dk(0));
  r = as(T.token, [{ id: 'rt3', type: 'WORIGHT', badge: 'EMP-07', on: true, days: 30, t: at(0) }]);
  expect('v28: given for 1 month: works until 29 days from today, logged with the date', !r.refused.length && get(T.token).wo.rights.untilIds['EMP-07'] === dk(29) && sheets.Production.data.some((x) => x[0] === 'rt3' && /given until/.test(x[8])));
  expect('v28: a worker never sees who else has it', Object.keys(get(WK).wo.rights.untilIds).length === 0 && get(WK).wo.rights.ids.length === 0);
  { const keep = props.LABEL_RIGHTS;
    props.LABEL_RIGHTS = JSON.stringify({ until: { 'EMP-07': dk(-1) } });
    expect('v28: the right stops after its last day', get(WK).wo.rights.me === false && !call({ action: 'wocreate', t: WK, req: 'rq-old', orders: [{ net: WN, qty: 1 }] }).ok);
    props.LABEL_RIGHTS = JSON.stringify({ day: dk(0), ids: ['EMP-07'] });
    expect('v28: rights saved by version 27 (today only) still work today', get(WK).wo.rights.me === true);
    props.LABEL_RIGHTS = keep; }
  r = as(T.token, [{ id: 'rt4', type: 'WORIGHT', badge: 'EMP-07', on: true, days: 182, t: at(0) }]);
  expect('v28: given for 6 months: until 181 days from today', get(T.token).wo.rights.untilIds['EMP-07'] === dk(181));
  const g0 = get(WK);
  expect('everyone reads the open orders with every net; workers get no numbers per person', g0.v === 31 && g0.wo.orders.length === 3 && g0.wo.orders[0].nets.length === 3 && g0.wo.orders[0].nets[0][2] === 'wait' && g0.wo.daily.length === 0 && g0.wo.rights.me === true);
  const C1 = 'WOMQD001-01/3', C2 = 'WOMQD001-02/3', C3 = 'WOMQD001-03/3';
  r = as(WK, [{ id: 'w-r1', type: 'WOSTEP', code: C1, act: 'RECV', from: [0, 'wait'], t: at(0) }]);
  expect('Cutting received: saved', !r.refused.length && netRow(C1)[5] === 'recv' && netRow(C1)[6] === 'EMP-07');
  r = as(T.token, [{ id: 'w-r1b', type: 'WOSTEP', code: C1, act: 'RECV', from: [0, 'wait'], t: at(1) }]);
  expect('received twice (another phone): refused, says who has it', r.refused.length === 1 && /already received at Cutting by Test Stitcher/.test(r.refused[0].why));
  r = as(WK, [{ id: 'w-r1', type: 'WOSTEP', code: C1, act: 'RECV', from: [0, 'wait'], t: at(0) }]);
  expect('the same scan sent again (offline retry) is applied once, no error', !r.refused.length && sheets.Production.data.filter((x) => x[0] === 'w-r1').length === 1);
  r = as(WK, [{ id: 'w-d2', type: 'WOSTEP', code: C2, act: 'DONE', from: [0, 'recv'], t: at(2) }]);
  expect('a step cannot be skipped: Done before Received is refused', r.refused.length === 1 && /waiting for Cutting/.test(r.refused[0].why));
  r = as(WK, [{ id: 'w-d1', type: 'WOSTEP', code: C1, act: 'DONE', from: [0, 'recv'], t: at(12) }]);
  expect('Cutting done: the net waits for Stitch base, 12 minutes counted for the cutter', !r.refused.length && netRow(C1)[4] === 1 && netRow(C1)[5] === 'wait' && netRow(C1)[12] === 'EMP-07' && sheets.Production.data.find((x) => x[0] === 'w-d1')[9] === 12);
  const d1 = get(T.token).wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Cutting');
  expect('Production daily: 1 received, 1 done, 12 minutes for that person at Cutting today', d1 && d1.recv === 1 && d1.done === 1 && d1.min === 12 && d1.timed === 1 && d1.day === DAY0);
  r = as(T.token, [{ id: 'rp1', type: 'WOREPRINT', code: C2, label: 2, t: at(13) }]);
  expect('reprint a lost label: the net now has label 2', !r.refused.length && netRow(C2)[9] === 2);
  r = as(WK, [{ id: 'w-old', type: 'WOSTEP', code: C2, act: 'RECV', from: [0, 'wait'], t: at(14) }, { id: 'w-new', type: 'WOSTEP', code: C2 + '-R2', act: 'RECV', from: [0, 'wait'], t: at(14) }]);
  expect('the old label stops working, the new one (-R2) works', r.refused.length === 1 && r.refused[0].id === 'w-old' && /Old label/.test(r.refused[0].why) && netRow(C2)[5] === 'recv');
  as(WK, [{ id: 'w-d2b', type: 'WOSTEP', code: C2 + '-R2', act: 'DONE', from: [0, 'recv'], t: at(20) }, { id: 'w-r2b', type: 'WOSTEP', code: C2 + '-R2', act: 'RECV', from: [1, 'wait'], t: at(21) }]);
  r = as(T.token, [{ id: 'w-bk', type: 'WOSTEP', code: C2 + '-R2', act: 'BACK', to: 0, reason: 'Cut too short', from: [1, 'recv'], t: at(22) }]);
  expect('send back for rework: back at Cutting, rework counted, the cutter gets the rework', !r.refused.length && netRow(C2)[4] === 0 && netRow(C2)[5] === 'wait' && netRow(C2)[11] === 1 && netRow(C2)[12] === '' && get(T.token).wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Cutting').rework === 1);
  r = as(WK, [{ id: 'w-rj0', type: 'WOSTEP', code: C3, act: 'REJECT', from: [0, 'wait'], t: at(23) }, { id: 'w-rj', type: 'WOSTEP', code: C3, act: 'REJECT', reason: 'Torn', from: [0, 'wait'], t: at(23) }]);
  expect('reject needs a reason; then the net is rejected with it', r.refused.length === 1 && r.refused[0].id === 'w-rj0' && netRow(C3)[5] === 'rejected' && netRow(C3)[17] === 'Torn');
  r = as(WK, [{ id: 'w-bulk', type: 'WOBULK', order: 'WOMQD002', act: 'RECV', step: 0, t: at(30) }]);
  expect('a worker cannot do a whole order at once', r.refused.length === 1);
  r = as(T.token, [{ id: 'm-bulk', type: 'WOBULK', order: 'WOMQD002', act: 'RECV', step: 0, for: 'EMP-07', t: at(30) }, { id: 'm-bulk2', type: 'WOBULK', order: 'WOMQD002', act: 'DONE', step: 0, for: 'EMP-07', t: at(45) }]);
  expect('whole order for an unknown employee number is refused', as(T.token, [{ id: 'm-bad', type: 'WOBULK', order: 'WOMQD002', act: 'RECV', step: 0, for: 'EMP-999', t: at(29) }]).refused.length === 1);
  expect('manager: whole order received and done at Cutting, counted for the person who cut', !r.refused.length && nets().filter((x) => x[1] === 'WOMQD002').every((x) => x[4] === 1 && x[5] === 'wait' && x[12] === 'EMP-07') && get(T.token).wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Cutting').done === 4);
  expect('the manager is kept as the one who entered it', sheets.Production.data.filter((x) => String(x[0]).indexOf('m-bulk2#') === 0).every((x) => x[2] === 'EMP-07' && x[13] === 'EMP-06'));
  r = as(T.token, [{ id: 'm-set', type: 'WOSET', codes: [C1], step: 5, status: 'wait', reason: 'Test', t: at(50) }]);
  expect('manager fix: the net is put at Rack-in', !r.refused.length && netRow(C1)[4] === 5 && netRow(C1)[5] === 'wait');
  const sk0 = get(T.token).stock[WB] || 0, bx = 'BR-C1-R3', inb0 = (get(T.token).shelf.find((y) => y.box === bx && y.net === WB) || { qty: 0 }).qty;
  r = as(WK, [{ id: 'w-in', type: 'WOSTEP', code: C1, act: 'RACKIN', loc: bx, from: [5, 'wait'], t: at(55) }]);
  let g = get(T.token);
  expect('rack-in: stock +1 and the box +1, like IN, and it shows in the scan log', !r.refused.length && g.stock[WB] === sk0 + 1 && g.shelf.find((y) => y.box === bx && y.net === WB).qty === inb0 + 1 && netRow(C1)[5] === 'racked' && netRow(C1)[8] === bx && sheets.Scans.data.some((x) => x[0] === 'w-in' && x[2] === 'WOIN'));
  r = as(T.token, [{ id: 'm-un', type: 'WOUNDO', undoes: 'w-in', reason: 'Wrong box', t: at(56) }]);
  r = as(WK, [{ id: 'w-un0', type: 'WOUNDO', undoes: 'm-set', reason: 'x', t: at(56) }]);
  expect('a worker cannot undo the manager\'s scan', r.refused.length === 1);
  g = get(T.token);
  expect('undo rack-in: stock and box back, the net waits for Rack-in again', g.stock[WB] === sk0 && g.shelf.find((y) => y.box === bx && y.net === WB).qty === inb0 && netRow(C1)[4] === 5 && netRow(C1)[5] === 'wait' && !!sheets.Production.data.find((x) => x[0] === 'w-in')[17]);
  r = as(WK, [{ id: 'w-un2', type: 'WOUNDO', undoes: 'w-d1', reason: 'Scanned twice', t: at(57) }]);
  expect('a worker cannot undo a scan older than 15 minutes', r.refused.length === 1 && /Too late/.test(r.refused[0].why));
  r = as(T.token, [{ id: 'w-un2m', type: 'WOUNDO', undoes: 'w-d1', reason: 'Scanned twice', t: at(57) }]);
  expect('undo refused when the net has moved on since', r.refused.length === 1 && /moved on/.test(r.refused[0].why));
  const base9 = () => (get(T.token).wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Stitch base') || { recv: 0 }).recv;
  as(WK, [{ id: 'w-r9', type: 'WOSTEP', code: 'WOMQD002-01/2', act: 'RECV', from: [1, 'wait'], t: at(60) }]);
  const b9 = base9();
  r = as(WK, [{ id: 'w-un9', type: 'WOUNDO', undoes: 'w-r9', reason: 'Wrong net or color', t: at(61) }]);
  expect('undo your own last scan: the net is back, your number goes down', !r.refused.length && netRow('WOMQD002-01/2')[5] === 'wait' && base9() === b9 - 1);
  as(WK, [{ id: 'w-in2', type: 'WOSTEP', code: C1, act: 'RACKIN', loc: 'TOP', from: [5, 'wait'], t: at(62) }]);
  as(T.token, [{ id: 'm-set2', type: 'WOSET', codes: [C2], step: 5, status: 'wait', reason: 'Test', t: at(63) }]);
  as(WK, [{ id: 'w-in3', type: 'WOSTEP', code: C2 + '-R2', act: 'RACKIN', loc: bx, from: [5, 'wait'], t: at(64) }]);
  let o1 = get(T.token).wo.orders.find((o) => o.id === 'WOMQD001');
  expect('order done when every net is on the rack or rejected: 2 racked, 1 rejected', o1.state === 'done' && o1.racked === 2 && o1.rejected === 1 && !!o1.finished);
  as(T.token, [{ id: 'm-back', type: 'WOSET', codes: [C3], step: 0, status: 'wait', reason: 'Fixed', t: at(65) }]);
  o1 = get(T.token).wo.orders.find((o) => o.id === 'WOMQD001');
  expect('a rejected net brought back opens the order again', o1.state === 'open' && o1.rejected === 0 && netRow(C3)[5] === 'wait');
  r = as(T.token, [{ id: 'm-due', type: 'WODUE', order: 'WOMQD002', due: at(90), t: at(66) }]);
  expect('manager sets a due time', !r.refused.length && get(T.token).wo.orders.find((o) => o.id === 'WOMQD002').due === at(90));
  const mo = JSON.parse(ctx.doGet({ parameter: { t: T.token, prod: MON0 } }).text), mw = JSON.parse(ctx.doGet({ parameter: { t: WK, prod: MON0 } }).text);
  expect('monthly download: managers get the month per person and step, workers do not', mo.ok && mo.daily.some((x) => x.who === 'EMP-07' && x.step === 'Cutting') && !mw.ok);
  // finished long ago: the net rows move to "WO nets done" at night, Production keeps every scan
  as(T.token, [{ id: 'm-rj', type: 'WOSET', codes: [C3], step: 0, status: 'rejected', reason: 'Torn', t: at(67) }]);
  sheets['Work orders'].data.find((x) => x[0] === 'WOMQD001')[8] = new Date(Date.now() - 20 * 864e5);
  const p0 = sheets.Production.data.length;
  ctx.dailySnapshot();
  expect('night: nets of orders finished over 14 days ago move to "WO nets done", Production is kept', !nets().some((x) => x[1] === 'WOMQD001') && sheets['WO nets done'].data.filter((x) => x[1] === 'WOMQD001').length === 3 && sheets.Production.data.length === p0 && nets().length === 3);
  // ---- delete work orders (version 13): managers and the owner, reason needed, racked nets can come off stock ----
  const stk = () => get(T.token).stock[WB] || 0, boxq = (b) => (get(T.token).shelf.find((y) => y.box === b && y.net === WB) || { qty: 0 }).qty;
  const s1 = stk(), top1 = boxq('TOP'), bx1 = boxq(bx), cut1 = get(T.token).wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Cutting').done;
  r = as(WK, [{ id: 'del-w', type: 'WODELETE', orders: ['WOMQD001'], reason: 'Test orders', stockOff: true, t: at(70) }]);
  expect('delete: a worker cannot delete work orders', r.refused.length === 1 && get(T.token).wo.orders.some((o) => o.id === 'WOMQD001'));
  r = as(T.token, [{ id: 'del-0', type: 'WODELETE', orders: ['WOMQD001'], reason: '', stockOff: true, t: at(70) }]);
  expect('delete: a reason is needed', r.refused.length === 1 && /why/.test(r.refused[0].why));
  r = as(T.token, [{ id: 'del-1', type: 'WODELETE', orders: ['WOMQD001'], reason: 'Test orders', stockOff: true, history: true, t: at(71) }]);
  let gd = get(T.token);
  expect('delete one order: it is gone with its nets (also the finished ones)', !r.refused.length && !gd.wo.orders.some((o) => o.id === 'WOMQD001') && !sheets['WO nets done'].data.slice(1).some((x) => x[1] === 'WOMQD001') && !nets().some((x) => x[1] === 'WOMQD001'));
  expect('delete: the 2 racked nets come off stock and off their boxes (TOP and ' + bx + ')', stk() === s1 - 2 && boxq('TOP') === top1 - 1 && boxq(bx) === bx1 - 1);
  expect('delete: its step history goes, and the people\'s numbers go down', !sheets.Production.data.slice(1).some((x) => x[4] === 'WOMQD001') && gd.wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Cutting').done < cut1);
  expect('delete: its rack-in lines leave the scan log; one delete line is added', !sheets.Scans.data.some((x) => x[2] === 'WOIN' && x[5] === 'WOMQD001') && sheets.Scans.data.some((x) => x[0] === 'del-1' && /Deleted 1 work order/.test(x[11]) && /reason: Test orders/.test(x[11])));
  expect('delete: every removed row is kept in the "WO deleted" tab', sheets['WO deleted'].data.filter((x) => /WOMQD001/.test(x[4])).length >= 3 && sheets['WO deleted'].data.some((x) => x[3] === 'Production'));
  r = as(T.token, [{ id: 'del-1', type: 'WODELETE', orders: ['WOMQD001'], reason: 'Test orders', stockOff: true, t: at(71) }]);
  expect('delete sent twice (phone was offline) changes nothing the second time', !r.refused.length && stk() === s1 - 2);
  r = as(WK, [{ id: 'w-gone', type: 'WOSTEP', code: 'WOMQD001-03/3', act: 'RECV', from: [0, 'wait'], t: at(72) }]);
  expect('a label of a deleted order no longer works', r.refused.length === 1 && /not found/.test(r.refused[0].why));
  as(WK, [{ id: 'w-k1', type: 'WOSTEP', code: 'WOMQD003-01/1', act: 'RECV', from: [0, 'wait'], t: at(73) }]);
  const prodK = sheets.Production.data.filter((x) => x[4] === 'WOMQD003').length;
  r = as(T.token, [{ id: 'del-2', type: 'WODELETE', orders: ['WOMQD003'], reason: 'Made by mistake', history: false, t: at(74) }]);
  expect('delete keeping the step history: order gone, its scans stay in Production', !r.refused.length && !get(T.token).wo.orders.some((o) => o.id === 'WOMQD003') && sheets.Production.data.filter((x) => x[4] === 'WOMQD003').length === prodK && prodK > 0);
  r = as(T.token, [{ id: 'del-all', type: 'WODELETE', all: true, reason: 'Test orders', stockOff: true, restart: true, t: at(75) }]);
  expect('clear all work orders: none left, and the next order is WOMQD001 again', !r.refused.length && get(T.token).wo.orders.length === 0 && nets().length === 0 && call({ action: 'wocreate', t: T.token, req: 'rq9', orders: [{ net: WN, qty: 2 }] }).orders[0].id === 'WOMQD001');
  r = as(T.token, [{ id: 'del-none', type: 'WODELETE', orders: ['WOMQD777'], reason: 'x', t: at(76) }]);
  expect('delete of an order that is not there is refused', r.refused.length === 1);
  // ---- version 14: one order with many sizes, a purpose (FBA ...), and where packed nets go ----
  const GN = 'DN-210x105-GR', stkOf = (id) => get(T.token).stock[id] || 0;
  r = call({ action: 'wocreate', t: T.token, req: 'rq14', orders: [{ lines: [{ net: WN, qty: 2 }, { net: GN, qty: 1 }, { net: WN, qty: 1 }], purpose: 'FBA', ref: 'FBA15XYZ', note: 'Shipment for Mumbai', due: at(600) }] });
  const MO = r.ok && r.orders[0];
  expect('v14: one order holds many sizes (same size twice adds up): 4 nets, 2 lines, FBA with the shipment ID', MO && MO.qty === 4 && MO.lines.length === 2 && MO.lines[0].qty === 3 && MO.purpose === 'FBA' && MO.ref === 'FBA15XYZ' && MO.net === 'MIX' && MO.note === 'Shipment for Mumbai');
  const M1 = MO.id + '-01/4', M4 = MO.id + '-04/4';
  expect('v14: the nets are numbered over the whole order, each with its own size', netRow(M1)[3] === WN && netRow(MO.id + '-03/4')[3] === WN && netRow(M4)[3] === GN);
  expect('v14: an order over 1000 nets in all is refused', !call({ action: 'wocreate', t: T.token, orders: [{ lines: [{ net: WN, qty: 600 }, { net: GN, qty: 500 }] }] }).ok);
  as(T.token, [{ id: 'v14-set', type: 'WOSET', codes: [M1, M4, MO.id + '-02/4'], step: 5, status: 'wait', reason: 'Test', t: at(80) }]);
  const fs0 = stkOf(WN), gs0 = stkOf(GN);
  r = as(WK, [{ id: 'v14-rd0', type: 'WOSTEP', code: M1, act: 'READY', from: [5, 'wait'], t: at(81) }]);
  expect('v14: Ready needs where it goes', r.refused.length === 1);
  r = as(WK, [{ id: 'v14-rd', type: 'WOSTEP', code: M1, act: 'READY', dest: 'FBA', from: [5, 'wait'], t: at(81) }]);
  expect('v14: packed net Ready for FBA: kept apart with the shipment ID, NOT in stock', !r.refused.length && netRow(M1)[5] === 'ready' && netRow(M1)[18] === 'FBA' && netRow(M1)[19] === 'FBA15XYZ' && stkOf(WN) === fs0);
  const rk = (get(T.token).wo.daily.find((x) => x.who === 'EMP-07' && x.step === 'Rack-in') || { done: 0 }).done;
  expect('v14: the Ready scan counts as the last step for the person', rk >= 1);
  r = as(WK, [{ id: 'v14-in', type: 'WOSTEP', code: M4, act: 'RACKIN', loc: 'TOP', from: [5, 'wait'], t: at(82) }]);
  expect('v14: a worker can still send a packed net of an FBA order to the racks: stock +1', !r.refused.length && stkOf(GN) === gs0 + 1 && netRow(M4)[5] === 'racked' && netRow(M4)[18] === 'Top');
  r = as(WK, [{ id: 'v14-mv0', type: 'WOSTEP', code: M1, act: 'RACKIN', loc: 'TOP', from: [6, 'ready'], t: at(83) }]);
  expect('v14: a worker cannot move a ready (FBA) net into stock', r.refused.length === 1 && /manager/.test(r.refused[0].why) && stkOf(WN) === fs0);
  r = as(T.token, [{ id: 'v14-mv', type: 'WOSTEP', code: M1, act: 'RACKIN', loc: 'TOP', from: [6, 'ready'], t: at(84) }]);
  expect('v14: a manager moves a ready net to the top of the racks: stock +1 now', !r.refused.length && stkOf(WN) === fs0 + 1 && netRow(M1)[5] === 'racked');
  const rk2 = (get(T.token).wo.daily.find((x) => x.who === 'EMP-00' && x.step === 'Rack-in') || { done: 0 }).done;
  r = as(T.token, [{ id: 'v14-mvu', type: 'WOUNDO', undoes: 'v14-mv', reason: 'Wrong', t: at(85) }]);
  expect('v14: undo the move: stock back, the net is ready for FBA again', !r.refused.length && stkOf(WN) === fs0 && netRow(M1)[5] === 'ready' && (get(T.token).wo.daily.find((x) => x.who === 'EMP-00' && x.step === 'Rack-in') || { done: 0 }).done === rk2);
  r = as(T.token, [{ id: 'v14-bulk', type: 'WOBULK', order: MO.id, act: 'READY', dest: 'FBA', t: at(86) }]);
  let mq = get(T.token).wo.orders.find((o) => o.id === MO.id);
  expect('v14: manager: all packed nets ready for FBA at once; the order shows 2 ready, 1 racked', !r.refused.length && mq.ready === 2 && mq.racked === 1 && mq.nets[1][10] === WN && mq.nets[1][11] === 'FBA');
  r = as(T.token, [{ id: 'v14-dest', type: 'WODEST', order: MO.id, purpose: 'FBA', ref: 'FBA99NEW', comment: 'moved shipment', note: 'Goes to: FBA', t: at(87) }]);
  mq = get(T.token).wo.orders.find((o) => o.id === MO.id);
  expect('v14: manager changes the shipment ID: the ready nets follow', !r.refused.length && mq.ref === 'FBA99NEW' && netRow(M1)[19] === 'FBA99NEW' && mq.note === 'moved shipment');
  expect('v14: a worker cannot change where an order goes', as(WK, [{ id: 'v14-dw', type: 'WODEST', order: MO.id, purpose: 'Rack', t: at(87) }]).refused.length === 1);
  r = as(WK, [{ id: 'v14-sh', type: 'WOSTEP', code: M1, act: 'SHIP', from: [6, 'ready'], t: at(88) }]);
  expect('v14: Shipped: the net leaves, stock never changed', !r.refused.length && netRow(M1)[5] === 'shipped' && stkOf(WN) === fs0);
  expect('v14: the order is not done while a net is still in production', get(T.token).wo.orders.find((o) => o.id === MO.id).state !== 'done');
  as(T.token, [{ id: 'v14-set3', type: 'WOSET', codes: [MO.id + '-03/4'], step: 5, status: 'wait', reason: 'Test', t: at(88) }, { id: 'v14-bulk3', type: 'WOBULK', order: MO.id, act: 'READY', dest: 'FBA', t: at(88) }]);
  expect('v14: every net packed and ready: the order is done (ready to ship) and still shows its nets', (() => { const o = get(T.token).wo.orders.find((x) => x.id === MO.id); return o.state === 'done' && o.ready === 2 && o.nets.length === 4; })());
  r = as(T.token, [{ id: 'v14-bs', type: 'WOBULK', order: MO.id, act: 'SHIP', t: at(89) }]);
  mq = get(T.token).wo.orders.find((o) => o.id === MO.id);
  expect('v14: whole order shipped at once: 3 shipped, 1 racked, done', !r.refused.length && mq.shipped === 3 && mq.racked === 1 && mq.ready === 0 && mq.state === 'done');
  expect('v14: old one-size orders still work (purpose Rack)', call({ action: 'wocreate', t: T.token, orders: [{ net: WN, qty: 1 }] }).orders[0].purpose === 'Rack');
  // ---- version 15: pick list short → production (managers). One rack order, labels not printed; more of the same net joins it ----
  const SN = 'DN-215x110-BR', ord = (id) => get(T.token).wo.orders.find((o) => o.id === id), shortOf = () => get(T.token).wo.orders.filter((o) => o.lines.length === 1 && o.lines[0].net === SN);
  r = as(WK, [{ id: 'sh-w', type: 'WOSHORT', net: SN, qty: 25, owed: 2, t: at(90) }]);
  expect('v15: a worker cannot send to production', r.refused.length === 1 && /manager/.test(r.refused[0].why) && !shortOf().length);
  r = as(T.token, [{ id: 'sh-1', type: 'WOSHORT', net: SN, netName: '215x110 Brown', qty: 25, owed: 2, t: at(90) }]);
  let so = shortOf()[0];
  expect('v15: manager sends 25: a rack order, labels not printed, 2 owed, 25 nets', !r.refused.length && so && so.qty === 25 && so.wait === true && so.owed === 2 && so.purpose === 'Rack' && so.nets.length === 25 && !!netRow(so.id + '-25/25'));
  r = as(T.token, [{ id: 'sh-1', type: 'WOSHORT', net: SN, qty: 25, owed: 2, t: at(90) }]);
  expect('v15: the same send twice (phone sent again) is saved once', shortOf().length === 1 && ord(so.id).qty === 25);
  r = as(T.token, [{ id: 'sh-2', type: 'WOSHORT', net: SN, qty: 25, owed: 3, t: at(91) }]);
  so = ord(so.id);
  expect('v15: labels not printed yet: the next send joins the same order (50 nets, 5 owed), the net codes follow', !r.refused.length && shortOf().length === 1 && so.qty === 50 && so.owed === 5 && so.nets.length === 50 && !!netRow(so.id + '-01/50') && !netRow(so.id + '-01/25') && !!netRow(so.id + '-50/50'));
  r = as(T.token, [{ id: 'sh-p', type: 'WOPRINTED', order: so.id, qty: 50, t: at(92) }]);
  expect('v15: labels printed: the order is no longer waiting', !r.refused.length && ord(so.id).wait === false);
  r = as(T.token, [{ id: 'sh-3', type: 'WOSHORT', net: SN, qty: 10, owed: 1, t: at(93) }]);
  const so2 = shortOf().find((o) => o.id !== so.id);
  expect('v15: after printing, a new send makes a new order', !r.refused.length && shortOf().length === 2 && so2 && so2.qty === 10 && so2.wait && ord(so.id).qty === 50);
  r = as(T.token, [{ id: 'sh-4', type: 'WOSHORT', net: SN, qty: 5, owed: 0, t: at(94) }, { id: 'sh-p2', type: 'WOPRINTED', order: so2.id, qty: 10, t: at(95) }]);
  const so3 = shortOf().find((o) => o.id !== so.id && o.id !== so2.id);
  expect('v15: labels printed from an older copy (10 of 15): the 10 keep their codes, the 5 added after become a new order', !r.refused.length && ord(so2.id).qty === 10 && !ord(so2.id).wait && !!netRow(so2.id + '-10/10') && !netRow(so2.id + '-15/15') &&
    so3 && so3.qty === 5 && so3.wait && so3.nets.length === 5 && ord(so2.id).owed === 1 && so3.owed === 0 && nets().filter((x) => x[1] === so2.id).length === 10);
  as(T.token, [{ id: 'sh-rt', type: 'WORIGHT', badge: 'EMP-07', on: false, t: at(96) }]);
  r = as(WK, [{ id: 'sh-pw', type: 'WOPRINTED', order: so3.id, qty: 5, t: at(96) }]);
  expect('v15: a worker without label printing cannot mark labels printed', r.refused.length === 1 && ord(so3.id).wait);
  r = as(WK, [{ id: 'sh-scan', type: 'WOSTEP', code: so3.id + '-01/5', act: 'RECV', from: [0, 'wait'], t: at(97) }]);
  expect('v15: a net of the order is scanned: its labels exist, so nothing more joins it', !r.refused.length && !ord(so3.id).wait);
  expect('v15: a send of 1001 nets or a window net is refused', as(T.token, [{ id: 'sh-x1', type: 'WOSHORT', net: SN, qty: 1001, t: at(98) }, { id: 'sh-x2', type: 'WOSHORT', net: 'XX', qty: 5, t: at(98) }]).refused.length === 2);

  // ---- version 19: Mark complete (managers): nets made and stocked by hand, no scans. Stock does not change ----
  const MC = call({ action: 'wocreate', t: T.token, orders: [{ net: WN, qty: 3 }] }).orders[0].id, stock0 = JSON.stringify(sheets.Stock.data);
  as(WK, [{ id: 'mc-r', type: 'WOSTEP', code: MC + '-01/3', act: 'RECV', from: [0, 'wait'], t: at(99) }]);
  r = as(WK, [{ id: 'mc-w', type: 'WOCLOSE', order: MC, reason: 'Made without scanning', t: at(99) }]);
  expect('v19: a worker cannot mark an order complete', r.refused.length === 1 && /manager/.test(r.refused[0].why) && ord(MC).state !== 'done');
  r = as(T.token, [{ id: 'mc-0', type: 'WOCLOSE', order: MC, t: at(99) }]);
  expect('v19: Mark complete needs a reason', r.refused.length === 1);
  r = as(T.token, [{ id: 'mc-1', type: 'WOCLOSE', order: MC, reason: 'Made without scanning', t: at(100) }]);
  expect('v19: manager marks complete: every net closed, the order is done, stock unchanged, logged with who and why', !r.refused.length && ord(MC).state === 'done' && nets().filter((x) => x[1] === MC).every((x) => x[5] === 'closed' && x[6] === 'EMP-06') &&
    JSON.stringify(sheets.Stock.data) === stock0 && sheets.Production.data.filter((x) => String(x[0]).indexOf('mc-1#') === 0 && x[8] === 'Completed by hand').length === 3 && sheets.Scans.data.some((x) => x[0] === 'mc-1' && x[2] === 'WOCLOSE' && x[13] === 'Made without scanning'));
  r = as(WK, [{ id: 'mc-s', type: 'WOSTEP', code: MC + '-02/3', act: 'RECV', from: [0, 'closed'], t: at(101) }, { id: 'mc-s2', type: 'WOSTEP', code: MC + '-02/3', act: 'RECV', t: at(101) }]);
  expect('v19: a closed net cannot be scanned at a step', r.refused.length === 2 && /completed by hand/.test(r.refused[1].why));
  r = as(T.token, [{ id: 'mc-2', type: 'WOCLOSE', order: MC, reason: 'again', t: at(101) }]);
  expect('v19: nothing left to close: refused', r.refused.length === 1 && /No net/.test(r.refused[0].why));
  r = as(T.token, [{ id: 'mc-3', type: 'WOSET', codes: [MC + '-02/3'], step: 1, status: 'wait', reason: 'still to stitch', t: at(102) }]);
  expect('v19: Change brings a closed net back: the order is open again', !r.refused.length && netRow(MC + '-02/3')[5] === 'wait' && ord(MC).state === 'open');

  // ---- version 17: custom size orders from the team's order sheet ----
  const WEB = 'Website Orders', AMZ = 'Amazon test';
  const web = orderTabs[WEB] = makeSheet(WEB), amz = orderTabs[AMZ] = makeSheet(AMZ);
  web.data.push(['Purchase Date', 'Shipment Date', 'Order Status', 'Order ID', 'Name', 'Phone', 'Product Type', '\nHeight        ', 'Width', 'UNIT of Measure', 'Color', 'Unit Qty', 'Total Qty', ' VELCRO \nROLL \nSIZE (mm)', 'Amazon Seller Note', 'Production Ready', 'Website Name']);
  web.data.push(['Thu, 3 Dec, 2026']);
  web.data.push(['02/12/2026', 'Thu, 3 December, 2026', 'Order Received Paid', '#9001', 'Secret Customer', '9999999999', 'Door', '210', '95', 'CM', 'BLACK', '1', '1', '6230', 'Magnetic Door Mosquito Net (Classic)', 'Ready']);
  web.data.push(['02/12/2026', 'Wed, 2 December, 2026', 'Order Received Paid', '#9002', 'Secret Customer', '', 'Window', '116', '112', 'CM', 'GREY', '2', '3', '4690', 'Grey', 'Ready']);
  web.data.push(['', '', '', '', '', '', 'Window', '90', '70', 'cm', 'GREY', '1', '', '3330']);
  web.data.push(['02/12/2026', 'Thu, 3 December, 2026', 'Order Received Paid', '#9003', 'Secret Customer', '', 'Door', '150', '150', 'CM', 'GREY', '1', '1', '', '', 'Ready']);
  web.data.push(['02/12/2026', 'Thu, 3 December, 2026', 'Order Received Paid', '#9004', 'Secret Customer', '', 'Window', '50', '60', 'CM', 'CREAM', '1', '1', '2000', 'Waiting for customer photo', 'Hold']);
  web.data.push(['02/12/2026', 'Thu, 3 December, 2026', 'Order Received Paid', '#9005', 'Secret Customer', '', '', '50', '60', 'CM', 'CREAM', '1', '1', '2000', '', 'Ready']);
  web.data.push(['02/12/2026', 'Thu, 3 December, 2026', 'Order Received Paid', '#9006', 'Secret Customer', '', 'Window', '50', '60', 'CM', 'CREAM', '1', '1', '2000', '', '']);
  web.data.push(['02/12/2026', 'Fri, 4 December, 2026', 'Order Received Paid', '#9007', 'Secret Customer', '', 'Door', '200', '90', 'CM', 'Royal Brown', '1', '1', '', '', 'Ready']);
  amz.data.push(['Purchase Date', 'Shipment Date', 'Order Status', 'Order ID', 'Name', 'Phone Number', 'Custom Size\nHeight        Width', '', 'UNIT of Measure', 'Color', 'Unit Qty', 'Total Qty', ' VELCRO \nROLL \nSIZE (mm)', 'Amazon Seller Note', 'Payment Type', 'Production']);
  amz.data.push(['01/12/2026', 'Wed, 2 December, 2026', 'Order Received Paid', '403-1234567-7654321', 'Secret Customer', '9999999999', '44.5', '31', 'IN', 'WHITE', '1', '1', '3500', 'White\n44.5 inch x 31 inch - 1 qty', 'Amazon Link', 'Ready']);
  amz.data.push(['01/12/2026', 'Wed, 2 December, 2026', 'Order Received Paid', '402-1111111-2222222', 'Secret Customer', '', '9', '9', 'YD', 'BLACK', '1', '1', '', 'Bird net', 'Amazon Link', 'Ready']);
  const cusGet = (tok) => JSON.parse(ctx.doGet({ parameter: { t: tok, custom: '1' } }).text);
  r = call({ action: 'cusconfig', t: T.token, link: 'https://docs.google.com/spreadsheets/d/' + ORDER_ID + '/edit', tabs: [WEB, AMZ] });
  expect('v17: only an admin sets the order sheet', !r.ok && /admin/.test(r.error));
  r = call({ action: 'cusconfig', t: A.token, link: 'https://docs.google.com/spreadsheets/d/1someOtherSheetWeCannotOpen123/edit', tabs: [WEB, AMZ] });
  expect('v17: a sheet the app cannot open is refused', !r.ok && /cannot open/.test(r.error));
  r = call({ action: 'cusconfig', t: A.token, link: 'https://docs.google.com/spreadsheets/d/' + ORDER_ID + '/edit', tabs: [WEB, 'Nope'] });
  expect('v17: a tab name that is not there is refused', !r.ok && /Nope/.test(r.error));
  r = call({ action: 'cusconfig', t: A.token, link: 'https://docs.google.com/spreadsheets/d/' + ORDER_ID + '/edit#gid=1', tabs: [WEB, AMZ] });
  expect('v17: admin sets the order sheet and its two tabs', r.ok && r.tabs.join() === WEB + ',' + AMZ);
  as(T.token, [{ id: 'cu-rt', type: 'WORIGHT', badge: 'EMP-07', on: false, t: at(100) }]);
  expect('v17: a worker without label printing cannot read custom orders', !cusGet(WK).ok);
  let cl = cusGet(T.token);
  const cOf = (id) => cl.orders.find((o) => o.id === id);
  expect('v17: Ready rows are listed, Hold is counted, blank Production is left out', cl.ok && cOf('#9001') && cOf('#9002') && !cOf('#9004') && !cOf('#9006') && cl.hold === 1);
  expect('v31: the held order is listed with its sizes and the seller note as the reason; nothing private', cl.held.length === 1 && cl.held[0].id === '#9004' && cl.held[0].note === 'Waiting for customer photo' && cl.held[0].lines.length === 1 && cl.held[0].lines[0].col === 'CREAM' && cl.held[0].total === 1 && !/Secret|9999/.test(JSON.stringify(cl.held)));
  expect('v17: no name or phone ever leaves the order sheet', !/Secret Customer|9999999999/.test(JSON.stringify(cl)));
  expect('v17: sorted by shipment date (2 Dec first)', cl.orders[0].ship.indexOf('2 December') >= 0);
  expect('v17: a window order with 2 sizes: units, velcro and quantities read', cOf('#9002').problems.length === 0 && cOf('#9002').total === 3 && cOf('#9002').lines[1].unit === 'CM' && cOf('#9002').lines[0].vel === '4690');
  expect('v17: the Amazon tab: every row is a window, the order number is its digits', cOf('403-1234567-7654321') && cOf('403-1234567-7654321').key === '40312345677654321' && !cOf('403-1234567-7654321').lines[0].door && !cOf('403-1234567-7654321').problems.length);
  expect('v21: a door as high as wide is stopped', /higher than it is wide/.test(cOf('#9003').problems.join()));
  expect('v17: no product type is stopped', /Product type/.test(cOf('#9005').problems.join()));
  expect('v17: a unit that is not CM, IN or FT is stopped', /CM, IN or FT/.test(cOf('402-1111111-2222222').problems.join()));
  expect('v17: a Royal door is marked Royal, no velcro on doors', cOf('#9007').lines[0].royal && cOf('#9007').lines[0].col === 'BROWN' && !cOf('#9001').lines[0].royal && cOf('#9001').lines[0].vel === '');
  { // v30: Product Type Door Classic / Door Premium decides the door type (owner 28 Dec 2026)
    const ty = (type, col, note) => ctx.cusCheck_({ tab: WEB, row: 2, raw: '#9900', status: '', ship: '', note: note || '', tq: '1', lines: [{ row: 2, h: '205', w: '95', unit: 'CM', col: col, qty: '1', vel: '', type: type }] }, {});
    const p1 = ty('Door Premium', 'BLACK'), c1 = ty('Door Classic', 'BLACK'), c2 = ty('door classic', 'Royal Black', 'Royal door'), p2 = ty('DOOR PREMIUM', 'Grey', 'Classic'), d1 = ty('Door', 'BLACK'), d2 = ty('Door', 'BLACK', 'Magnetic Door Mosquito Net (Royal Premium)');
    expect('v30: Door Premium and Door Classic are doors with no problem', [p1, c1, c2, p2].every((x) => !x.problems.length && x.lines[0].door));
    expect('v30: Door Premium is premium whatever the colour or note says', p1.lines[0].royal && p2.lines[0].royal && p2.lines[0].col === 'GREY');
    expect('v30: Door Classic is classic even with Royal in the colour or note', !c1.lines[0].royal && !c2.lines[0].royal && c2.lines[0].col === 'BLACK');
    expect('v30: a plain Door is read as before (note Royal = premium)', !d1.lines[0].royal && d2.lines[0].royal);
  }
  const pk = (id) => { const o = cOf(id); return { tab: o.tab, row: o.row, id: o.id }; };
  r = call({ action: 'cussend', t: WK, pick: [pk('#9001')] });
  expect('v17: a worker cannot send to production', !r.ok);
  r = call({ action: 'cussend', t: T.token, req: 'CQ-1', pick: [pk('#9001'), pk('#9002'), pk('403-1234567-7654321'), pk('#9003')] });
  const cord = (id) => get(T.token).wo.orders.find((o) => o.id === id);
  expect('v18: sent together: ONE custom work order CW001 with every customer order inside', r.ok && r.orders.map((o) => o.id).join() === 'CW001' && r.refused.length === 1 && /higher than it is wide/.test(r.refused[0].why));
  const cw = cord('CW001');
  expect('v18: CW001 holds 3 customer orders, 1 door and 4 windows, purpose Custom', cw.purpose === 'Custom' && cw.qty === 5 && cw.custom.subs.length === 3 && /3 customer orders · 1 door, 4 windows/.test(cw.note));
  expect('v18: each net keeps its own barcode (order number + net number) and its customer order', cw.nets.map((n) => n[13]).join() === '9001001,9002001,9002002,9002003,40312345677654321001' && cw.nets[2][12] === '#9002');
  expect('v18: the send answer carries the nets, so the labels print at once', r.orders[0].nets.length === 5);
  r = call({ action: 'cussend', t: T.token, req: 'CQ-1', pick: [pk('#9001')] });
  expect('v18: the same send again (answer lost) makes nothing twice', r.again && r.orders[0].id === 'CW001' && get(T.token).wo.orders.filter((o) => /^CW/.test(o.id)).length === 1);
  const appCol = web.data[0].indexOf('App status');
  expect('v18: an App status column is added at the end and filled on every row of each order', appCol === 17 && /^Sent to production · CW001 · 3 labels/.test(web.data[3][appCol]) && /^Sent to production · CW001 · 1 label /.test(web.data[2][appCol]) && /^Sent to production/.test(web.data[4][appCol]) && /^Sent to production · CW001/.test(amz.data[1][amz.data[0].indexOf('App status')]));
  expect('v17: no other cell of the order sheet changed', web.data[3].slice(0, 17).join('|') === '02/12/2026|Wed, 2 December, 2026|Order Received Paid|#9002|Secret Customer||Window|116|112|CM|GREY|2|3|4690|Grey|Ready|');
  cl = cusGet(T.token);
  expect('v17: sent orders leave the list', !cOf('#9001') && !cOf('#9002') && cl.sent >= 3);
  // window net: Cutting, Stitching, Packing, Ready to ship. Barcode = 9002 + net 002
  const wstep = (id, act, from, extra) => as(WK, [Object.assign({ id, type: 'WOSTEP', code: '9002002', act, from, t: at(110) }, extra || {})]);
  r = wstep('cuw1', 'RECV', [0, 'wait']); wstep('cuw2', 'DONE', [0, 'recv']); wstep('cuw3', 'RECV', [1, 'wait']); r = wstep('cuw4', 'DONE', [1, 'recv']);
  expect('v17: a custom window net scanned by its barcode: after Stitching it goes straight to Packing', !r.refused.length && netRow('9002002')[4] === 4);
  wstep('cuw5', 'RECV', [4, 'wait']); wstep('cuw6', 'DONE', [4, 'recv']);
  r = wstep('cuw7', 'RACKIN', [5, 'wait'], { loc: 'TOP' });
  expect('v17: a custom net never goes into stock', r.refused.length === 1 && /never goes into stock/.test(r.refused[0].why));
  r = wstep('cuw8', 'READY', [5, 'wait'], { dest: 'FBA' });
  expect('v17: a custom net cannot go to FBA', r.refused.length === 1);
  r = wstep('cuw9', 'READY', [5, 'wait'], { dest: 'Custom' });
  expect('v18: Ready to ship: the status of that customer order only', !r.refused.length && netRow('9002002')[5] === 'ready' && netRow('9002002')[19] === '#9002' && /^In production · 1 of 3 ready/.test(web.data[3][appCol]) && /^Sent to production/.test(web.data[2][appCol]));
  // door net: the 5 door steps
  const dcode = '9001001';
  [['cud1', 'RECV', [0, 'wait']], ['cud2', 'DONE', [0, 'recv']], ['cud3', 'RECV', [1, 'wait']], ['cud4', 'DONE', [1, 'recv']]].forEach((s) => { const q = as(WK, [{ id: s[0], type: 'WOSTEP', code: dcode, act: s[1], from: s[2], t: at(111) }]); if (q.refused.length) console.log(q.refused); });
  expect('v17: a custom door net goes on to Stitch sides', netRow(dcode)[4] === 2);
  r = as(T.token, [{ id: 'cud5', type: 'WOSET', codes: [dcode], step: 5, status: 'wait', reason: 'test', t: at(112) }, { id: 'cud6', type: 'WOSTEP', code: dcode, act: 'READY', dest: 'Custom', from: [5, 'wait'], t: at(112) }]);
  expect('v18: all nets of one customer order ready: its rows say Ready to ship', !r.refused.length && /^Ready to ship/.test(web.data[2][appCol]));
  web.data.splice(1, 0, ['someone added a row above']); // the team inserts a row: the app finds the order again by its number
  r = as(WK, [{ id: 'cud7', type: 'WOSTEP', code: dcode, act: 'SHIP', from: [6, 'ready'], t: at(113) }]);
  expect('v17: rows moved in the order sheet: the status still goes on the right row', !r.refused.length && /^Shipped/.test(web.data[3][appCol]) && web.data[3][3] === '#9001');
  // a customer cancels one net: a manager takes it out, the order gets smaller
  r = as(WK, [{ id: 'cun0', type: 'WONETDEL', order: 'CW001', codes: ['9002003'], reason: 'Customer cancelled', t: at(113) }]);
  expect('v18: a worker cannot take a net out', r.refused.length === 1 && /manager/.test(r.refused[0].why));
  r = as(T.token, [{ id: 'cun1', type: 'WONETDEL', order: 'CW001', codes: ['9002003'], reason: 'Customer cancelled', t: at(113) }]);
  expect('v18: a manager takes one net out: CW001 goes from 5 to 4 nets, the row is kept in "WO deleted"', !r.refused.length && cord('CW001').qty === 4 && !netRow('9002003') && sheets['WO deleted'].data.some((x) => /9002003/.test(x[4]) && x[2] === 'Customer cancelled'));
  expect('v18: the other nets keep their barcodes and steps', netRow('9002002')[5] === 'ready' && netRow('9002001')[5] === 'wait' && cord('CW001').custom.subs.length === 3);
  r = as(T.token, [{ id: 'cun1', type: 'WONETDEL', order: 'CW001', codes: ['9002001'], reason: 'again', t: at(113) }]);
  expect('v18: the same take-out sent twice is done once', netRow('9002001'));
  r = as(T.token, [{ id: 'cun2', type: 'WONETDEL', order: 'CW001', codes: ['40312345677654321001'], reason: 'Customer cancelled', t: at(114) }]);
  expect('v18: the last net of a customer order taken out: that order leaves CW001 and its App status is cleared (it can be sent again)', !r.refused.length && cord('CW001').qty === 3 && cord('CW001').custom.subs.length === 2 && amz.data[1][amz.data[0].indexOf('App status')] === '');
  // replacement: the same order number again
  web.data.push(['03/12/2026', 'Fri, 4 December, 2026', 'Order Received Paid', '#9001', 'Secret Customer', '', 'Door', '210', '95', 'CM', 'BLACK', '1', '1', '', '', 'Ready']);
  web.data.push(['03/12/2026', 'Fri, 4 December, 2026', 'Order Received Paid', 'Replacement\n#9001', 'Secret Customer', '', 'Door', '210', '95', 'CM', 'BLACK', '1', '1', '', 'Replacement', 'Ready']);
  cl = cusGet(T.token);
  const twice = cl.orders.filter((o) => o.id === '#9001');
  expect('v17: the same order number again is stopped unless it says Replacement', twice.length === 2 && /Already sent/.test(twice[0].problems.join()) && !twice[1].problems.length && twice[1].rep === 1);
  r = call({ action: 'cussend', t: T.token, pick: [{ tab: twice[1].tab, row: twice[1].row, id: '#9001' }] });
  expect('v18: the next send is CW002; a replacement goes on counting the net numbers (barcode 9001002)', r.ok && r.orders[0].id === 'CW002' && r.orders[0].custom.subs[0].rep === 1 && !as(WK, [{ id: 'cur1', type: 'WOSTEP', code: '9001002', act: 'RECV', from: [0, 'wait'], t: at(114) }]).refused.length);
  r = as(T.token, [{ id: 'cudel', type: 'WODELETE', orders: ['CW002'], reason: 'test', t: at(115) }]);
  expect('v18: a deleted custom order frees its rows in the order sheet (App status cleared)', !r.refused.length && web.data[web.data.length - 1][appCol] === '');
  r = as(T.token, [{ id: 'cun3', type: 'WONETDEL', order: 'CW001', codes: ['9001001', '9002001', '9002002'], reason: 'test', t: at(116) }]);
  expect('v18: every net taken out: the work order is gone', !r.refused.length && !cord('CW001'));
  expect('v17: an unknown number is not a work order net', as(WK, [{ id: 'cux', type: 'WOSTEP', code: '1234567', act: 'RECV', from: [0, 'wait'], t: at(116) }]).refused.length === 1);
  // ---- version 20: the customer changes an order after it was sent (Change in the Production column), left-over nets ----
  web.data.push(['05/12/2026', 'Sat, 5 December, 2026', 'Order Received Paid', '#9100', 'Secret Customer', '', 'Window', '100', '80', 'CM', 'BLACK', '1', '2', '3000', '', 'Ready']);
  const r9100 = web.data.length; // sheet row number of #9100
  web.data.push(['', '', '', '', '', '', 'Window', '60', '50', 'CM', 'BLACK', '1', '', '2500', '', 'Ready']);
  cl = cusGet(T.token);
  r = call({ action: 'cussend', t: T.token, req: 'CQ-9100', pick: [pk('#9100')] });
  const CWC = r.orders[0].id;
  expect('v20: #9100 sent: 2 nets 9100001 and 9100002', r.ok && !!netRow('9100001') && !!netRow('9100002'));
  web.data[r9100][7] = '50'; web.data[r9100][8] = '60'; // the same window written width first: the same net (owner 7 Dec 2026)
  cl = cusGet(T.token);
  expect('v21: a window written the other way round (50x60 for 60x50) is not a change', !cOf('#9100'));
  web.data[r9100][7] = '60'; web.data[r9100][8] = '50';
  as(WK, [{ id: 'ch-r1', type: 'WOSTEP', code: '9100001', act: 'RECV', from: [0, 'wait'], t: at(118) }]);
  web.data[r9100 - 1][7] = '104'; // the customer changed the height of net 1; Production still says Ready
  cl = cusGet(T.token);
  expect('v20: the sheet changed but Production does not say Change: flagged, cannot be done', cOf('#9100') && cOf('#9100').change && /does not say Change/.test(cOf('#9100').problems.join()) && cOf('#9100').change.changed.length === 1);
  web.data[r9100 - 1][15] = 'Change';
  cl = cusGet(T.token);
  const chg = cOf('#9100');
  expect('v20: Production says Change and the app sees it: net 1 was 100x80, now 104x80', chg && !chg.problems.length && chg.change.changed.length === 1 && chg.change.changed[0].no === 1 && /100x80/.test(chg.change.changed[0].was) && /104x80/.test(chg.change.changed[0].now) && chg.change.ch === 1);
  r = call({ action: 'cuschange', t: WK, tab: chg.tab, row: chg.row, id: chg.id });
  expect('v20: a worker cannot make new labels', !r.ok);
  r = call({ action: 'cuschange', t: T.token, tab: chg.tab, row: chg.row, id: chg.id });
  expect('v20: Make new labels: net 1 gets a new barcode 9100003 (never used before), keeps its step, CH1, net number 1', r.ok && r.ch === 1 && r.codes.join() === '9100003' && !netRow('9100001') && netRow('9100003')[5] === 'recv' && /104x80/.test(netRow('9100003')[3]) && r.order.custom.subs.find((x) => x.id === '#9100').chs['9100003'] === 1 && r.order.custom.subs.find((x) => x.id === '#9100').nos['9100003'] === 1);
  expect('v20: the order sheet says Changed · CH1', /^Changed · CH1 · 1 new label/.test(web.data[r9100 - 1][appCol]));
  r = as(WK, [{ id: 'ch-old', type: 'WOSTEP', code: '9100001', act: 'DONE', from: [0, 'recv'], t: at(119) }]);
  expect('v20: the old label stops working and says which label to use', r.refused.length === 1 && /old label.*CH1.*9100003/.test(r.refused[0].why));
  r = as(WK, [{ id: 'ch-new', type: 'WOSTEP', code: '9100003', act: 'DONE', from: [0, 'recv'], t: at(119) }]);
  expect('v20: the CH1 label works from the same step', !r.refused.length && netRow('9100003')[4] === 1);
  cl = cusGet(T.token);
  expect('v20: done once: the change is not listed again', !cOf('#9100'));
  web.data[r9100 - 1][1] = 'Mon, 7 December, 2026';
  cl = cusGet(T.token);
  r = call({ action: 'cuschange', t: T.token, tab: cOf('#9100').tab, row: cOf('#9100').row, id: '#9100' });
  expect('v20: a new ship date: CH2 and a new label for every net of that order', r.ok && r.ch === 2 && r.codes.length === 2 && r.codes.indexOf('9100004') >= 0 && r.codes.indexOf('9100005') >= 0 && !netRow('9100003') && /7 December/.test(r.order.custom.subs.find((x) => x.id === '#9100').ship));
  r = as(WK, [{ id: 'ch-old2', type: 'WOSTEP', code: '9100001', act: 'RECV', t: at(120) }]);
  expect('v20: the first label points to the newest one', r.refused.length === 1 && /CH2/.test(r.refused[0].why));
  // left-over nets: kept with where they sit, then used for a new order that fits
  const LON = 'CU-W-100x80-CM-BLACK-3000-C';
  r = as(WK, [{ id: 'lo-w', type: 'WOLEFT', act: 'keep', net: LON, from: '#9100', code: '9100001', place: 'AL-C1-R1', t: at(121) }]);
  expect('v20: a worker cannot keep a left-over', r.refused.length === 1);
  r = as(T.token, [{ id: 'lo-1', type: 'WOLEFT', act: 'keep', net: LON, from: '#9100', code: '9100001', place: 'al-c1-r1', t: at(121) }, { id: 'lo-1', type: 'WOLEFT', act: 'keep', net: LON, from: '#9100', t: at(121) }]);
  expect('v20: manager keeps the old net as a left-over LO001 at AL-C1-R1 (sent twice: kept once)', !r.refused.length && sheets['Left-overs'].data.length === 2 && sheets['Left-overs'].data[1][0] === 'LO001' && sheets['Left-overs'].data[1][6] === 'AL-C1-R1' && get(T.token).wo.left.length === 1);
  r = as(T.token, [{ id: 'lo-2', type: 'WOLEFT', act: 'scrap', net: 'CU-D-210x95-CM-BLACK-0-C', from: '#9001', t: at(121) }]);
  expect('v20: a left-over can be scrapped (counted, not offered)', !r.refused.length && sheets['Left-overs'].data[2][7] === 'scrap' && get(T.token).wo.left.length === 1);
  web.data.push(['05/12/2026', 'Sun, 6 December, 2026', 'Order Received Paid', '#9101', 'Secret Customer', '', 'Window', '98', '78', 'CM', 'BLACK', '1', '1', '3000', '', 'Ready']);
  web.data.push(['05/12/2026', 'Sun, 6 December, 2026', 'Order Received Paid', '#9102', 'Secret Customer', '', 'Window', '90', '78', 'CM', 'BLACK', '1', '1', '3000', '', 'Ready']);
  cl = cusGet(T.token);
  expect('v20: a left-over up to 2 inches bigger is offered (trim), a smaller order is not offered it twice', cOf('#9101').left.length === 1 && cOf('#9101').left[0].lo === 'LO001' && !cOf('#9101').left[0].exact && cOf('#9101').left[0].place === 'AL-C1-R1' && cOf('#9102').left.length === 0);
  r = call({ action: 'cussend', t: T.token, req: 'CQ-9101', pick: [Object.assign(pk('#9101'), { lo: ['LO001'] })] });
  expect('v20: used for #9101: that net starts at Cutting to trim, the left-over is used', r.ok && /Left-over LO001.*trim/.test(netRow('9101001')[17]) && sheets['Left-overs'].data[1][7] === 'used' && sheets['Left-overs'].data[1][10] === '9101001' && get(T.token).wo.left.length === 0);
  expect('v21: a door written width first (90 x 200) is read as height 200, width 90', (() => { const c = ctx.cusCheck_({ tab: 'x', row: 2, raw: '#1', ship: '', status: '', note: '', tq: '', lines: [{ row: 2, h: '90', w: '200', unit: 'CM', col: 'GREY', qty: '1', vel: '', type: 'Door' }] }, {}); return !c.problems.length && c.lines[0].h === '200' && c.lines[0].w === '90'; })());
  expect('v21: same net either way round, a real number change is still a change', ctx.cusSame_('CU-W-60x50-CM-BLACK-2500-C') === ctx.cusSame_('CU-W-50x60-CM-BLACK-2500-C') && ctx.cusSame_('CU-D-200x90-CM-GREY-0-C') === ctx.cusSame_('CU-D-90x200-CM-GREY-0-C') && ctx.cusSame_('CU-D-200x90-CM-GREY-0-C') !== ctx.cusSame_('CU-D-192x90-CM-GREY-0-C'));
  expect('v20: exactly the size: straight to Ready to ship', (() => { const f = ctx.loFits_(LON, LON); return f === 2; })());
  // ---- version 25: the Fix pop-up (the sheet changed, Production does not say Change): resolved in the app ----
  web.data.push(['10/12/2026', 'Mon, 14 December, 2026', 'Order Received Paid', '#9300', 'Secret Customer', '', 'Window', '100', '80', 'CM', 'BLACK', '1', '2', '3000', '', 'Ready']);
  const r9300 = web.data.length;
  web.data.push(['', '', '', '', '', '', 'Window', '70', '60', 'CM', 'BLACK', '1', '', '2600', '', '']);
  cl = cusGet(T.token);
  r = call({ action: 'cussend', t: T.token, req: 'CQ-9300', pick: [pk('#9300')] });
  const CW93 = r.orders[0].id;
  as(WK, [{ id: 'fx-r1', type: 'WOSTEP', code: '9300001', act: 'RECV', from: [0, 'wait'], t: at(122) }, { id: 'fx-r2', type: 'WOSTEP', code: '9300002', act: 'RECV', from: [0, 'wait'], t: at(122) }]);
  web.data[r9300 - 1][7] = '98'; // net 1 changed in the sheet, Production still says Ready
  cl = cusGet(T.token);
  expect('v25: changed without Change: Fix can be done in the app (ask)', cOf('#9300') && cOf('#9300').change.ask === 1 && cOf('#9300').problems.length === 1 && cOf('#9300').change.changed[0].step === 0 && cOf('#9300').change.changed[0].st === 'recv');
  const fx = (tok, o) => call(Object.assign({ action: 'cusfix', t: tok, tab: cOf('#9300').tab, row: cOf('#9300').row, id: '#9300' }, o));
  expect('v25: a worker without Fix rights cannot fix; the custom list is closed to them', !fx(WK, { act: 'mistake', reason: 'Sheet error' }).ok && !cusGet(WK).ok);
  r = as(WK, [{ id: 'fxr-w', type: 'WOFIXRIGHT', badge: 'EMP-07', on: true, t: at(122) }]);
  expect('v25: a worker cannot give Fix rights', r.refused.length === 1);
  r = as(T.token, [{ id: 'fxr-1', type: 'WOFIXRIGHT', badge: 'EMP-07', on: true, t: at(122) }]);
  expect('v25: a manager gives Fix rights; the worker reads them (fix, not label printing) and sees the custom list', !r.refused.length && get(WK).wo.rights.fix === true && get(WK).wo.rights.me === false && get(T.token).wo.rights.fixIds.join() === 'EMP-07' && cusGet(WK).ok && cusGet(WK).send === false);
  expect('v25: a fix needs a reason', /Say why/.test(fx(WK, { act: 'mistake', reason: ' ' }).error));
  r = fx(WK, { act: 'mistake', reason: 'Sheet error', note: 'typed 98 by mistake' });
  expect('v25: Sheet mistake: the nets carry on as sent, the App status asks the order team to fix the row, logged with the reason', r.ok && /^Sheet mistake · .* carries on as sent · please fix this row/.test(web.data[r9300 - 1][appCol]) && netRow('9300001')[5] === 'recv' && sheets.Scans.data.some((x) => x[2] === 'CUSFIX' && /sheet mistake/.test(x[11]) && /typed 98/.test(x[13])));
  cl = cusGet(T.token);
  expect('v25: after Sheet mistake the same sheet is not flagged again', !cOf('#9300'));
  web.data[r9300 - 1][7] = '96'; // changed again: flagged again
  cl = cusGet(T.token);
  expect('v25: the sheet changed again: flagged again', cOf('#9300') && cOf('#9300').change.ask === 1);
  r = fx(T.token, { act: 'change', recut: 'no', reason: 'Customer asked' });
  expect('v25: Real change: the app writes Change in the Production column and makes the CH1 label', r.ok && r.ch === 1 && r.codes.join() === '9300003' && /^Change/.test(web.data[r9300 - 1][15]) && /^Changed · CH1/.test(web.data[r9300 - 1][appCol]));
  expect('v25: not recut: the started net goes back to Cutting and the old net is kept as a left-over', r.back.join() === '9300003' && netRow('9300003')[4] === 0 && netRow('9300003')[5] === 'wait' && sheets['Left-overs'].data.some((x) => x[1] === 'CU-W-100x80-CM-BLACK-3000-C' && x[3] === '#9300' && x[7] === 'kept'));
  cl = cusGet(T.token);
  expect('v25: done: not listed again', !cOf('#9300'));
  web.data[r9300 - 1][15] = 'Ready'; web.data[r9300 - 1][1] = 'Wed, 16 December, 2026'; // date only, Production back to Ready
  cl = cusGet(T.token);
  expect('v25: a date-only change is flagged with no net changed', cOf('#9300') && cOf('#9300').change.ask === 1 && !cOf('#9300').change.changed.length && cOf('#9300').change.ship);
  r = fx(T.token, { act: 'change', reason: 'Customer asked' });
  expect('v25: date only: CH2, a new label for each net, no net goes back', r.ok && r.ch === 2 && r.codes.length === 2 && !r.back.length && netRow('9300002') === undefined && r.order.nets.some((x) => x[2] === 'recv'));
  web.data[r9300 - 1][15] = 'Ready'; web.data[r9300][7] = '68'; // net 2 (started) a bit smaller: recut it
  cl = cusGet(T.token);
  r = fx(T.token, { act: 'change', recut: 'yes', reason: 'Customer asked' });
  const n2 = r.codes[0];
  expect('v25: recut: the started net keeps its step with its new label', r.ok && r.ch === 3 && !r.back.length && netRow(n2)[5] === 'recv' && /68x60/.test(netRow(n2)[3]));
  web.data[r9300 - 1][15] = 'Ready'; web.data[r9300][10] = 'WHITE';
  cl = cusGet(T.token);
  r = fx(T.token, { act: 'repl', reason: 'Amazon replacement' });
  expect('v25: Replacement: the sent nets carry on, App status says so', r.ok && /^Replacement · /.test(web.data[r9300 - 1][appCol]) && /BLACK/.test(netRow(n2)[3]));
  r = as(T.token, [{ id: 'fxr-2', type: 'WOFIXRIGHT', badge: 'EMP-07', on: false, t: at(123) }]);
  expect('v25: a manager takes Fix rights away', !r.refused.length && get(WK).wo.rights.fix === false && !cusGet(WK).ok);
  // a version 17 pilot order (one customer order per work order) still scans and tracks
  const W17 = sheets['Work orders'];
  W17.data.push(['C5555', 'CU-W-50x40-CM-WHITE-3000-C', '', 1, new Date(), 'T', '', 'open', '', 0, 0, '', 'old', 'Custom', '#5555', 'CU-W-50x40-CM-WHITE-3000-C:1', 0, 0, '', 0, JSON.stringify({ src: WEB, id: '#5555', key: '5555', off: 0, rep: 0, ship: '', rows: [99], st: '' })]);
  sheets['WO nets'].data.push(['C5555-01/1', 'C5555', 1, 'CU-W-50x40-CM-WHITE-3000-C', 0, 'wait', '', '', '', 1, '', 0, '', '', '', '', '', '', '', '']);
  r = as(WK, [{ id: 'cuold', type: 'WOSTEP', code: '5555001', act: 'RECV', from: [0, 'wait'], t: at(117) }]);
  expect('v18: a pilot order from version 17 (C5555) still scans by its barcode', !r.refused.length && netRow('C5555-01/1')[5] === 'recv');
  // ---- version 22: sizes in feet; order numbers with no digits (S00033) keep the zeros of their barcode ----
  web.data.push(['08/12/2026', 'Wed, 9 December, 2026', 'Order Received Paid', '#9200', 'Secret Customer', '', 'Window', '2', '2', 'FT', 'BLACK', '3', '3', '2565', '', 'Ready']);
  amz.data.push(['08/12/2026', 'Tue, 8 December, 2026', 'Order Received Paid', 'S00033\nINV/26-27/0038', 'Secret Customer', '', '76', '82', 'CM', 'WHITE', '1', '1', '3290', '', 'Amazon Link', 'Ready']);
  cl = cusGet(T.token);
  expect('v22: a window in feet (2 x 2 FT) goes through as written', cOf('#9200') && !cOf('#9200').problems.length && cOf('#9200').lines[0].unit === 'FT' && cOf('#9200').lines[0].h === '2');
  expect('v22: an S order number goes through like the others', cOf('S00033') && !cOf('S00033').problems.length && cOf('S00033').key === '');
  r = call({ action: 'cussend', t: T.token, req: 'CQ-9200', pick: [pk('#9200'), pk('S00033')] });
  const sNet = r.ok && r.orders[0].nets.find((n) => n[12] === 'S00033'), sCode = sNet && sNet[13];
  expect('v22: the S order gets a number that starts with 0, kept as text in WO nets', /^0\d{8}$/.test(sCode || '') && netRow(sCode) && typeof netRow(sCode)[0] === 'string' && netRow('9200001')[3] === 'CU-W-2x2-FT-BLACK-2565-C');
  ctx.WO_ = null; cl = cusGet(T.token);
  expect('v22: after sending, the S order and the feet order are not flagged as different', !cOf('S00033') && !cOf('#9200'));
  netRow(sCode)[0] = Number(sCode); // a code saved before version 22: Google Sheets made it a number and dropped the zeros
  ctx.WO_ = null; cl = cusGet(T.token);
  expect('v22: an old code that lost its zeros is read correctly: no false "sheet is different"', !cOf('S00033'));
  ctx.WO_ = null;
  r = as(WK, [{ id: 'cu-s1', type: 'WOSTEP', code: sCode, act: 'RECV', from: [0, 'wait'], t: at(130) }]);
  expect('v22: its label (with the zeros) still scans, and the code is saved back as text', !r.refused.length && netRow(sCode) && netRow(sCode)[5] === 'recv');
  expect('v22: feet are compared with feet for left-overs (1 ft = 30.48 cm)', ctx.loCm_(2, 'FT') === 60.96);
  sheets.Snapshots.data.splice(1); // the snapshot tests below start with no copies
}

// ---- daily snapshot and restore ----
ctx.dailySnapshot(); ctx.dailySnapshot();
const days = [...new Set(sheets.Snapshots.data.filter((x) => /^DAY-/.test(x[0])).map((x) => x[0]))];
expect('daily snapshot: one copy per day, running it twice keeps one', days.length === 1);
sheets.Snapshots.data.push(['DAY-20200101', new Date('2020-01-01'), 'Daily copy', 'Stock', '["X",""]']);
ctx.dailySnapshot();
expect('daily copies older than 30 days are removed', !sheets.Snapshots.data.some((x) => x[0] === 'DAY-20200101'));
const dayStock = state().stock[BX];
expect('admin sees the list of copies, a manager does not', get(A.token).snaps.some((x) => x.id === days[0] && x.rows > 0) && get(T.token).snaps.length === 0);
expect('preview of a copy: stock and box numbers (admin only)', (() => { const x = JSON.parse(ctx.doGet({ parameter: { t: A.token, snap: days[0] } }).text); const y = JSON.parse(ctx.doGet({ parameter: { t: T.token, snap: days[0] } }).text); return x.ok && x.stock[BX] === dayStock && x.shelf.some((b) => b.box === 'AL-C5-R3' && b.qty === 9) && !y.ok; })());
post([{ type: 'BOXQTY', net: BX, loc: 'AL-C5-R3', qty: 30, reason: 'Other: test' }]);
r = call({ t: T.token, events: [{ id: 'rsx', type: 'RESTORE', snap: days[0], t: new Date().toISOString() }] });
expect('a manager cannot restore', r.refused.length === 1 && inb('AL-C5-R3', BX) === 30);
r = call({ t: A.token, events: [{ id: 'rs9', type: 'RESTORE', snap: days[0], t: new Date().toISOString(), reason: 'test' }] });
expect('admin restore: stock and box numbers back to the copy', !r.refused.length && state().stock[BX] === dayStock && inb('AL-C5-R3', BX) === 9);
expect('restore saved a copy of before first, and logged it', sheets.Snapshots.data.some((x) => /before-restore$/.test(x[0]) && x[3] === 'In boxes' && JSON.parse(x[4])[3] === 30) && /restored from DAY-/.test(sheets.Scans.data[sheets.Scans.data.length - 1][11]));
r = call({ t: A.token, events: [{ id: 'rs10', type: 'RESTORE', snap: 'NOPE', t: new Date().toISOString() }] });
expect('restore from a copy that does not exist changes nothing', state().stock[BX] === dayStock && /refused/.test(sheets.Scans.data[sheets.Scans.data.length - 1][11]));

// ---- Owner level and reset to zero ----
sheets.Workers.data.find((w) => w[0] === 'EMP-00')[3] = 'Owner';
const O = login('EMP-00', '1234');
expect('the Owner signs in with level Owner', O.ok && O.me.level === 'Owner');
expect('the Owner can still do admin work', call({ action: 'admin', t: O.token, person: { id: 'EMP-07', unlock: true } }).ok);
expect('an admin cannot change the Owner or give the Owner level', (() => {
  sheets.Workers.data.find((w) => w[0] === 'EMP-06')[3] = 'Admin';
  const ad = login('EMP-06', '1234');
  const a1 = call({ action: 'admin', t: ad.token, person: { id: 'EMP-00', level: 'Worker' } }), a2 = call({ action: 'admin', t: ad.token, person: { id: 'EMP-07', level: 'Owner' } });
  sheets.Workers.data.find((w) => w[0] === 'EMP-06')[3] = 'Manager';
  return !a1.ok && !a2.ok;
})());
expect('the Owner cannot remove their own Owner level', !call({ action: 'admin', t: O.token, person: { id: 'EMP-00', level: 'Admin' } }).ok);
const later = (sec) => new Date(Date.now() + 60000 + sec * 1000).toISOString();
r = call({ t: T.token, events: [{ id: 'rs0', type: 'RESET', t: later(0), reason: 'Testing' }] });
expect('a manager cannot reset', r.refused.length === 1 && Object.keys(state().stock).length > 0);
const rowsBefore = ['Stock', 'Boxes', 'Counts', 'In boxes', 'Pick lists'].reduce((a, n) => a + sheets[n].data.length - 1, 0);
const scansBefore = sheets.Scans.data.length;
r = call({ t: O.token, events: [{ id: 'rs1', type: 'RESET', t: later(0), reason: 'Testing' }] });
s = get(O.token);
expect('Owner reset: stock, boxes, waiting counts and put aways are all empty', r.ok && !r.refused.length && Object.keys(s.stock).length === 0 && Object.keys(s.boxes).length === 0 && !s.counts.length && !s.shelf.length && !s.picks.length);
expect('reset: a snapshot of every cleared row is saved first', sheets.Snapshots.data.filter((x) => /^SNAP-\d+-\d+$/.test(x[0])).length === rowsBefore && sheets.Snapshots.data.some((x) => x[3] === 'Stock' && JSON.parse(x[4])[0] === NET));
expect('reset: the scan log is kept, with a Reset line', sheets.Scans.data.length === scansBefore + 1 && /reset to zero · snapshot SNAP-/.test(sheets.Scans.data[sheets.Scans.data.length - 1][11]));
expect('reset: doGet tells phones when the reset was', !!s.resetAt);
r = call({ t: T.token, events: [{ id: 'old1', type: 'OUT', net: NET, qty: 1, t: '2026-11-11T09:00:00.000Z' }, { id: 'old2', type: 'UNDO', undoes: 'ev1', t: later(5), reason: 'x', stock: { [NET]: 5 } }] });
expect('after reset: a scan made before it, and an undo of an old scan, are refused', r.refused.map((x) => x.id).join() === 'old1,old2' && Object.keys(get(O.token).stock).length === 0);
r = call({ t: T.token, events: [{ id: 'new1', type: 'BOXADD', loc: PICK, net: NET, qty: 6, t: later(5) }, { id: 'new2', type: 'BOXADD', loc: PICK, net: NET, qty: 2, t: later(6) }] });
s = get(O.token);
expect('after reset: put away starts again from zero and adds up', !r.refused.length && s.stock[NET] === 8 && s.shelf.length === 1 && s.shelf[0].qty === 8);
const snapN = sheets.Snapshots.data.length;
r = call({ t: O.token, events: [{ id: 'rs2', type: 'RESET', t: later(10), reason: 'Testing again' }] });
expect('reset can be repeated: back to zero again, new snapshot of the 2 rows', Object.keys(get(O.token).stock).length === 0 && sheets.Snapshots.data.length === snapN + 2);

// ---- version 23: Amazon orders, built hidden (Trial: the Owner only) ----
{
  const OW = login('EMP-00', '1234').token, MG = login('EMP-06', '1234').token, WKR = login('EMP-07', '5555').token;
  const amzGet = (tok) => JSON.parse(ctx.doGet({ parameter: { t: tok, amz: '1' } }).text);
  const nrow = (c) => sheets['WO nets'].data.find((x) => String(x[0]) === c);
  expect('v23 trial: only the Owner gets the Amazon page; managers and workers get nothing about it', get(OW).amz && get(OW).amz.access && get(OW).amz.mode === 'trial' && get(MG).amz === null && get(WKR).amz === null);
  expect('v23 trial: a manager cannot read Amazon data or ask for a refresh', !amzGet(MG).ok && !call({ action: 'amzrefresh', t: MG }).ok && !call({ action: 'amzsend', t: MG, lines: [{ order: 'x', item: 'y' }] }).ok);
  expect('v23: the office PC needs the feed key (none set yet)', !call({ action: 'amazonFeedWanted', key: '' }).ok && !call({ action: 'amazonFeed', key: 'guess', report: 'UNSHIPPED', rows: [] }).ok);
  expect('v23: only the Owner makes the feed key and changes who sees the page', !call({ action: 'amzset', t: MG, newKey: true }).ok && !call({ action: 'amzset', t: MG, mode: 'everyone' }).ok);
  const key = call({ action: 'amzset', t: OW, newKey: true }).key;
  expect('v23: the feed key is long and kept in Script Properties, not in the sheet', /^[0-9a-f]{64}$/.test(key) && props.AMZ_KEY === key && !JSON.stringify(sheets).includes(key));
  expect('v23: nothing wanted before someone taps Refresh', call({ action: 'amazonFeedWanted', key }).want === false);
  r = call({ action: 'amzrefresh', t: OW });
  let fw = call({ action: 'amazonFeedWanted', key });
  expect('v23: after Refresh the PC is asked for Waiting for pickup, Unshipped and (first time today) Picked up', r.ok && fw.want && fw.reports.join() === 'WAITING_FOR_PICKUP,UNSHIPPED,PICKED_UP' && !!props.AMZ_SEEN);
  const W1 = { 'order-id': '171-0000001-0000001', 'tracking-id': '362000000001', sku: 'MQ-60x90-BK', 'quantity-purchased': '2', 'order-item-id': '11', 'buyer-name': 'Secret Buyer', 'buyer-phone-number': '9999999999', 'ship-address-1': 'Secret Street' };
  r = call({ action: 'amazonFeed', key, report: 'WAITING_FOR_PICKUP', generatedAt: new Date().toISOString(), rows: [W1, { 'order-id': '403-1234567-7654321', 'tracking-id': '362000000002', sku: 'MQW-44x31-WH', 'quantity-purchased': '1' }] });
  expect('v23: a report is saved with only the columns the app needs: no buyer name, phone or address', r.ok && r.rows === 2 && !JSON.stringify(sheets['Amazon waiting'].data).match(/Secret|9999999999/) && sheets['Amazon waiting'].data[1][1] === '362000000001');
  expect('v23: still waiting for Unshipped', call({ action: 'amazonFeedWanted', key }).want === true);
  r = call({ action: 'amazonFeed', key, report: 'UNSHIPPED', rows: [
    { 'order-id': '171-0000001-0000001', 'order-item-id': '11', 'promise-date': '2026-12-15T23:59:59+05:30', sku: 'MQ-60x90-BK', 'quantity-purchased': '2', 'quantity-to-ship': '2', 'buyer-email': 'secret@example.com' },
    { 'order-id': '171-0000002-0000002', 'order-item-id': '21', 'promise-date': '2026-12-15', sku: 'MQ-3x4-WH', 'quantity-to-ship': '1' },
    { 'order-id': '403-1234567-7654321', 'order-item-id': '31', 'promise-date': '2026-12-16', sku: 'MQW-44x31-WH', 'quantity-to-ship': '1' },
    { 'order-id': '171-0000003-0000003', 'order-item-id': '41', 'promise-date': '2026-12-16', sku: 'NYL-BN-10x10-BK', 'quantity-to-ship': '1' }] });
  fw = call({ action: 'amazonFeedWanted', key });
  expect('v24: once Waiting and Unshipped are in, the PC is asked only for what is missing (Picked up)', r.ok && fw.reports.join() === 'PICKED_UP');
  call({ action: 'amazonFeedFailed', key, report: 'PICKED_UP', why: 'role pending' });
  expect('v24: a report the PC cannot get is not asked again until the next Refresh', call({ action: 'amazonFeedWanted', key }).want === false && JSON.parse(props.AMZ_STATE).failR.P.why === 'role pending' && JSON.parse(props.AMZ_STATE).by.U === 'Office PC');
  call({ action: 'amzrefresh', t: OW }); fw = call({ action: 'amazonFeedWanted', key });
  expect('v24: the next Refresh asks for all of them again', fw.want && fw.reports.join() === 'WAITING_FOR_PICKUP,UNSHIPPED,PICKED_UP');
  r = call({ action: 'amazonFeedFailed', key, report: 'WAITING_FOR_PICKUP', why: 'role pending' });
  r = call({ action: 'amzload', t: OW, report: 'WAITING_FOR_PICKUP', rows: [W1] });
  fw = call({ action: 'amazonFeedWanted', key });
  expect('v24: a file loaded by a person counts, with who loaded it; the PC is then asked only for Unshipped', r.ok && JSON.parse(props.AMZ_STATE).by.W === 'Owner' && !JSON.parse(props.AMZ_STATE).failR.W && fw.reports.join() === 'UNSHIPPED,PICKED_UP' && !JSON.stringify(sheets['Amazon waiting'].data).includes('Secret'));
  r = call({ action: 'amazonFeed', key, report: 'UNSHIPPED', rows: [
    { 'order-id': '171-0000001-0000001', 'order-item-id': '11', 'promise-date': '2026-12-15T23:59:59+05:30', sku: 'MQ-60x90-BK', 'quantity-purchased': '2', 'quantity-to-ship': '2' },
    { 'order-id': '171-0000002-0000002', 'order-item-id': '21', 'promise-date': '2026-12-15', sku: 'MQ-3x4-WH', 'quantity-to-ship': '1' },
    { 'order-id': '403-1234567-7654321', 'order-item-id': '31', 'promise-date': '2026-12-16', sku: 'MQW-44x31-WH', 'quantity-to-ship': '1' },
    { 'order-id': '171-0000003-0000003', 'order-item-id': '41', 'promise-date': '2026-12-16', sku: 'NYL-BN-10x10-BK', 'quantity-to-ship': '1' }] });
  call({ action: 'amazonFeedFailed', key, report: 'PICKED_UP', why: 'role pending' });
  expect('v24: nothing else is asked once Unshipped is in (Picked up failed this round)', call({ action: 'amazonFeedWanted', key }).want === false);
  let ad = amzGet(OW);
  expect('v23: the Owner reads the reports, the custom order from the order sheet and the status; no customer details', ad.ok && ad.trial && ad.reports.U.rows.length === 4 && ad.custom['403-1234567-7654321'] && ad.custom['403-1234567-7654321'].lines[0].h === '44.5' && !/Secret|secret@|9999999999/.test(JSON.stringify(ad)) && !!ad.state.got.U && ad.key === key);
  r = call({ action: 'amzsend', t: OW, req: 'AQ-1', lines: [{ order: '171-0000001-0000001', item: '11' }, { order: '171-0000002-0000002', item: '21' }, { order: '403-1234567-7654321', item: '31' }, { order: '171-0000009-0000009', item: '99' }] });
  const aw = r.ok && r.orders[0];
  expect('v23: Send to production makes one AW work order (trial) with one net per window; feet, custom and unknown lines are refused', aw && aw.id === 'AW001' && aw.qty === 2 && aw.custom.trial === 1 && aw.custom.subs[0].ship === '15 Dec 2026' && r.refused.length === 3 && /feet/.test(r.refused[0].why) && /custom/.test(r.refused[1].why));
  expect('v23: AW nets look like custom window nets: velcro roll ((60+90) x 2 + 13) x 10 = 3130 mm, barcode = order digits + net number', nrow('17100000010000001001') && nrow('17100000010000001001')[3] === 'CU-W-60x90-CM-BLACK-3130-C' && nrow('17100000010000001002'));
  expect('v23: sending the same line again is refused (already sent)', (() => { const x = call({ action: 'amzsend', t: OW, lines: [{ order: '171-0000001-0000001', item: '11' }] }); return x.ok && !x.orders.length && /AW001/.test(x.refused[0].why); })());
  expect('v23: the same request again gives back the same order, never a second one', call({ action: 'amzsend', t: OW, req: 'AQ-1', lines: [] }).orders[0].id === 'AW001');
  expect('v23 trial: managers and workers do not see the trial work order', !get(MG).wo.orders.some((o) => o.id === 'AW001') && !get(WKR).wo.orders.some((o) => o.id === 'AW001') && get(OW).wo.orders.some((o) => o.id === 'AW001'));
  const dBefore = sheets['Production daily'].data.length;
  r = call({ t: WKR, events: [{ id: 'aw-w1', type: 'WOSTEP', code: '17100000010000001001', act: 'RECV', from: [0, 'wait'], t: new Date().toISOString() }, { id: 'aw-m1', type: 'WODELETE', all: true, reason: 'x', t: new Date().toISOString() }] });
  expect('v23 trial: a worker scanning a trial label gets "not found"', r.refused[0].id === 'aw-w1' && /not found/.test(r.refused[0].why) && nrow('17100000010000001001')[5] === 'wait');
  ctx.WO_ = null;
  r = call({ t: MG, events: [{ id: 'aw-m2', type: 'WOSTEP', code: '17100000010000001001', act: 'RECV', from: [0, 'wait'], t: new Date().toISOString() }] });
  expect('v23 trial: a manager scanning it too', /not found/.test((r.refused[0] || {}).why || ''));
  r = call({ t: OW, events: [{ id: 'aw-o1', type: 'WOSTEP', code: '17100000010000001001', act: 'RECV', from: [0, 'wait'], t: new Date().toISOString() }] });
  expect('v23 trial: the Owner scans it through the steps; nobody\'s production numbers change', !r.refused.length && nrow('17100000010000001001')[5] === 'recv' && sheets['Production daily'].data.length === dBefore);
  r = call({ t: MG, events: [{ id: 'hand-m', type: 'AMZHAND', trk: '362000000001', order: '171-0000001-0000001', t: new Date().toISOString() }] });
  expect('v23 trial: a manager cannot hand over', r.refused.length === 1);
  r = call({ t: OW, events: [{ id: 'hand-o', type: 'AMZHAND', trk: '362000000001', order: '171-0000001-0000001', t: new Date().toISOString() }, { id: 'hand-o', type: 'AMZHAND', trk: '362000000001', order: '171-0000001-0000001' }] });
  expect('v23 trial: hand over is recorded once, marked trial, nothing shipped', !r.refused.length && sheets['Amazon hand over'].data.filter((x) => x[0] === 'hand-o').length === 1 && sheets['Amazon hand over'].data[1][6] === 'yes' && amzGet(OW).hand.length === 1);
  expect('v23: Trial cannot be opened to the team while trial data exists', /Delete the trial data/.test(call({ action: 'amzset', t: OW, mode: 'managers' }).error));
  const scansN = sheets.Scans.data.length;
  r = call({ action: 'amztrialdel', t: OW });
  expect('v23: Delete trial data removes the trial work order, its nets, sends and hand overs, with no line in the team\'s scan log', r.ok && r.orders === 1 && !nrow('17100000010000001001') && sheets['Amazon sent'].data.filter((x) => x[0]).length === 1 && sheets['Amazon hand over'].data.filter((x) => x[0]).length === 1 && sheets.Scans.data.length === scansN && !call({ action: 'amztrialdel', t: MG }).ok);
  r = call({ action: 'amzset', t: OW, mode: 'managers' });
  expect('v23: open to managers: a manager gets the page, a worker does not', r.ok && get(MG).amz.access && get(WKR).amz === null && amzGet(MG).ok && !amzGet(WKR).ok && amzGet(MG).key === undefined);
  r = call({ action: 'amzright', t: MG, id: '7', on: true });
  expect('v23: a manager gives the page to a worker', r.ok && get(WKR).amz.access && !call({ action: 'amzright', t: WKR, id: '80', on: true }).ok && !call({ action: 'amzcheck', t: WKR, on: true }).ok);
  orderTabs['Inventory(CM)'] = makeSheet('Inventory(CM)');
  orderTabs['Inventory(CM)'].data.push(['Size', 'BK', 'WH', 'GR', 'CR'], ['60x90', '3', '0', '1', '2'], ['50x50', '0', '0', '5', '2']);
  expect('v23: only an admin sets the window stock sheet; it is checked', !call({ action: 'amzstock', t: MG, id: ORDER_ID }).ok && call({ action: 'amzstock', t: OW, id: 'https://docs.google.com/spreadsheets/d/' + ORDER_ID + '/edit' }).sizes === 8);
  r = call({ action: 'amzcheck', t: MG, on: true }); ad = amzGet(MG);
  expect('v23: the manager switch Check stock reads the cm stock sheet, and says who switched it', r.ok && ad.check && ad.stock['60x90-BK'] === 3 && ad.stock['50x50-GR'] === 5 && ad.checkBy === 'Test Picker');
  r = call({ action: 'amzsend', t: MG, lines: [{ order: '171-0000001-0000001', item: '11' }] });
  const aw2 = r.orders[0];
  expect('v23 live: a real AW order, numbered from AW001 again, seen by the team', aw2 && aw2.id === 'AW001' && !aw2.custom.trial && get(WKR).wo.orders.some((o) => o.id === 'AW001') && sheets['Amazon sent'].data[1][8] === '');
  ['17100000010000001001', '17100000010000001002'].forEach((c) => { const x = nrow(c); x[4] = 6; x[5] = 'ready'; x[18] = 'Custom'; }); ctx.WO_ = null;
  r = call({ t: MG, events: [{ id: 'hand-l', type: 'AMZHAND', trk: '362000000001', order: '171-0000001-0000001', t: new Date().toISOString() }] });
  expect('v23 live: hand over ships the ready nets of that order', !r.refused.length && nrow('17100000010000001001')[5] === 'shipped' && nrow('17100000010000001002')[5] === 'shipped' && /17100000010000001001/.test(sheets['Amazon hand over'].data.find((x) => x[0] === 'hand-l')[7]));
  r = call({ t: MG, events: [{ id: 'hand-u', type: 'AMZUNHAND', undoes: 'hand-l', t: new Date().toISOString() }] });
  expect('v23 live: undo of a hand over puts the nets back to ready', !r.refused.length && nrow('17100000010000001001')[5] === 'ready' && !!sheets['Amazon hand over'].data.find((x) => x[0] === 'hand-l')[8] && amzGet(MG).hand.length === 0);
  r = call({ t: MG, events: [{ id: 'prt-1', type: 'AMZPRINT', trk: '362000000001', order: '171-0000001-0000001', auto: 'MQ-90x120-BK - Qty - 1', t: new Date().toISOString() }, { id: 'prt-1', type: 'AMZPRINT', trk: '362000000001', order: '171-0000001-0000001', auto: 'x' }] });
  const prt = amzGet(MG).printed;
  expect('v29: a printed packing sticker is kept once (tracking text, sticker text) and read back; no stock or scan log line', !r.refused.length && sheets['Amazon printed'].data.filter((x) => x[0] === 'prt-1').length === 1 && prt.length === 1 && prt[0].trk === '362000000001' && prt[0].auto === 'MQ-90x120-BK - Qty - 1' && !sheets.Scans.data.some((x) => x[0] === 'prt-1'));
  expect('v29: a printed sticker needs a tracking ID', call({ t: MG, events: [{ id: 'prt-2', type: 'AMZPRINT', trk: '', order: 'x' }] }).refused.length === 1);
  expect('v23: a wrong feed report name or rows that are not a list are refused', !call({ action: 'amazonFeed', key, report: 'ORDERS', rows: [] }).ok && !call({ action: 'amazonFeed', key, report: 'UNSHIPPED', rows: 'x' }).ok);
  r = call({ action: 'amazonFeedFailed', key, report: 'UNSHIPPED', why: 'throttled' });
  expect('v23: the PC reports a failure and the app shows it', r.ok && amzGet(MG).state.fail.why === 'throttled');
  call({ action: 'amzset', t: OW, mode: 'trial' });
}

// ---- version 26: window racks switch, feedback, usage ----
{
  const OW = login('EMP-00', '1234').token, MG = login('EMP-06', '1234').token, WKR = login('EMP-07', '5555').token;
  const lvl = get(OW).me.level;
  const resetWas = props.RESET_AT; delete props.RESET_AT; // the tests above reset with a fake clock
  expect('v26: window racks start Off', get(MG).win === 'Off');
  let r = call({ t: MG, events: [{ id: 'win-m1', type: 'BOXADD', net: 'WN-90x120-BK', loc: 'IR-C1-R3', qty: 5, t: new Date().toISOString() }] });
  expect('v26: Off: a manager\'s window IN is refused, nothing changes', r.refused.length === 1 && /not open/.test(r.refused[0].why) && !get(MG).stock['WN-90x120-BK']);
  expect('v26: only the owner switches window racks', !call({ action: 'winracks', t: MG, mode: 'Everyone' }).ok && (lvl !== 'Owner' || call({ action: 'winracks', t: OW, mode: 'Managers' }).ok));
  if (lvl !== 'Owner') props.WIN_RACKS = 'Managers';
  expect('v26: a bad mode is refused', lvl !== 'Owner' || !call({ action: 'winracks', t: OW, mode: 'Some' }).ok);
  r = call({ t: MG, events: [{ id: 'win-m2', type: 'BOXADD', net: 'WN-90x120-BK', loc: 'IR-C1-R3', qty: 5, t: new Date().toISOString() }] });
  const g = get(MG);
  expect('v26: Managers: a manager puts 5 window nets in IR-C1-R3; stock and the box go up like doors', !r.refused.length && g.win === 'Managers' && g.stock['WN-90x120-BK'] === 5 && g.shelf.some((x) => x.box === 'IR-C1-R3' && x.net === 'WN-90x120-BK' && x.qty === 5));
  r = call({ t: WKR, events: [{ id: 'win-w1', type: 'OUT', net: 'WN-90x120-BK', loc: 'IR-C1-R3', qty: 1, t: new Date().toISOString() }] });
  expect('v26: Managers: a worker\'s window OUT is refused', r.refused.length === 1 && get(MG).stock['WN-90x120-BK'] === 5);
  props.WIN_RACKS = 'Everyone';
  r = call({ t: WKR, events: [{ id: 'win-w2', type: 'OUT', net: 'WN-90x120-BK', loc: 'IR-C1-R3', qty: 1, t: new Date().toISOString() }] });
  expect('v26: Everyone: the worker\'s OUT goes through', !r.refused.length && get(MG).stock['WN-90x120-BK'] === 4);
  r = call({ t: WKR, events: [{ id: 'win-w3', type: 'BOXADD', net: 'WN-30x30-YW', loc: 'TOP', qty: 18, parts: [18], t: new Date().toISOString() }] });
  expect('v26: a box of 18 Yellow exhaust nets on top', !r.refused.length && get(MG).stock['WN-30x30-YW'] === 18);
  const scans0 = sheets.Scans.data.length;
  r = call({ t: WKR, station: 'Test', events: [{ id: 'fb1', type: 'FEEDBACK', kind: 'Idea', page: 'racks', text: 'Bigger size letters please', app: '26.1', t: new Date().toISOString() }, { id: 'fb1', type: 'FEEDBACK', kind: 'Idea', page: 'racks', text: 'Bigger size letters please' }, { id: 'fb2', type: 'FEEDBACK', text: '  ' }] });
  expect('v26: a worker sends feedback: kept once, not in the scan log; empty text refused', r.ok && sheets.Feedback.data.filter((x) => x[0] === 'fb1').length === 1 && sheets.Scans.data.length === scans0 && r.refused.length === 1 && r.refused[0].id === 'fb2');
  r = call({ t: WKR, events: [{ id: 'fb1', type: 'FEEDBACK', kind: 'Idea', page: 'racks', text: 'Bigger size letters please' }] });
  expect('v26: the same feedback sent again later is still kept once', sheets.Feedback.data.filter((x) => x[0] === 'fb1').length === 1);
  const fbW = JSON.parse(ctx.doGet({ parameter: { t: WKR, fb: '1' } }).text), fbM = JSON.parse(ctx.doGet({ parameter: { t: MG, fb: '1' } }).text);
  expect('v26: the worker sees their own feedback, the manager sees all and how many are new', fbW.ok && !fbW.all && fbW.list.length === 1 && fbM.all && fbM.list[0].status === 'New' && get(MG).fbNew === 1 && !get(WKR).fbNew);
  expect('v26: only a manager sets the status', !call({ action: 'fbstatus', t: WKR, id: 'fb1', status: 'Done' }).ok && call({ action: 'fbstatus', t: MG, id: 'fb1', status: 'Planned', reply: 'Next week' }).ok && sheets.Feedback.data.find((x) => x[0] === 'fb1')[8] === 'Planned' && get(MG).fbNew === 0);
  expect('v26: a wrong status is refused', !call({ action: 'fbstatus', t: MG, id: 'fb1', status: 'Maybe' }).ok);
  r = call({ t: WKR, events: [{ id: 'u1', type: 'USAGE', day: '2026-12-19', counts: { 'page:racks': 3, 'act:IN': 2 } }, { id: 'u1', type: 'USAGE', day: '2026-12-19', counts: { 'page:racks': 3 } }] });
  call({ t: WKR, events: [{ id: 'u1', type: 'USAGE', day: '2026-12-19', counts: { 'page:racks': 3 } }, { id: 'u2', type: 'USAGE', day: '2026-12-19', counts: { 'page:racks': 1, 'no:Not enough on top': 1 } }] });
  const ur = sheets['Usage daily'].data.filter((x) => x[1] === 'EMP-07' && x[3] === 'page:racks');
  expect('v26: usage adds up per person per day, a resend counts once, not in the scan log', r.ok && ur.length === 1 && ur[0][4] === 4 && ur[0][0] === '2026-12-19' && sheets.Scans.data.length === scans0);
  const uW = JSON.parse(ctx.doGet({ parameter: { t: WKR, usage: '30' } }).text), uM = JSON.parse(ctx.doGet({ parameter: { t: MG, usage: '30' } }).text), uA = JSON.parse(ctx.doGet({ parameter: { t: OW, usage: '400' } }).text);
  if (resetWas) props.RESET_AT = resetWas;
  expect('v26: only the owner or an admin reads usage', !uW.ok && !uM.ok && uA.ok && uA.list.some((x) => x.what === 'no:Not enough on top' && x.n === 1));
}

// ---- version 27: window nets on pick lists, window work orders (WOMQW) ----
{
  const OW = login('EMP-00', '1234').token, MG = login('EMP-06', '1234').token, WKR = login('EMP-07', '5555').token;
  const lvl = get(MG).me.level, resetWas = props.RESET_AT; delete props.RESET_AT;
  const now = () => new Date().toISOString(), W1 = 'WN-90x120-BK';
  props.WIN_RACKS = 'Off';
  let r = call({ t: MG, events: [{ id: 'v27-pl0', type: 'PICKLIST', list: 'PL-W0', lines: [{ net: W1, qty: 1 }], t: now() }] });
  expect('v27: window racks Off: a pick list with a window net is refused for a manager', lvl === 'Owner' || (r.refused.length === 1 && /not open/.test(r.refused[0].why)));
  props.WIN_RACKS = 'Everyone';
  const s0 = get(MG).stock[W1];
  r = call({ t: MG, events: [{ id: 'v27-pl1', type: 'PICKLIST', list: 'PL-W1', lines: [{ net: W1, qty: 2 }, { net: 'WN-30x30-YW', qty: 3 }], t: now() }] });
  let g = get(MG);
  expect('v27: a pick list with window and top-only exhaust nets comes off stock', !r.refused.length && g.stock[W1] === s0 - 2 && g.stock['WN-30x30-YW'] === 15);
  r = call({ action: 'wocreate', t: MG, req: 'v27-mix', orders: [{ lines: [{ net: W1, qty: 1 }, { net: 'DN-210x105-GR', qty: 1 }] }] });
  expect('v27: door and window nets in one order are refused', !r.ok && /separate/.test(r.error));
  r = call({ action: 'wocreate', t: MG, req: 'v27-bad', orders: [{ lines: [{ net: 'WN-90x120-XX', qty: 1 }] }] });
  expect('v27: a wrong window net id is refused', !r.ok);
  r = call({ action: 'wocreate', t: MG, req: 'v27-w1', orders: [{ lines: [{ net: W1, qty: 2 }, { net: 'WN-3x4FT-WH', qty: 1 }], purpose: 'Rack' }] });
  const wo = r.ok && r.orders[0];
  expect('v27: a window work order is WOMQW001 with 3 nets', r.ok && wo.id === 'WOMQW001' && wo.qty === 3 && sheets['WO nets'].data.some((x) => x[0] === 'WOMQW001-01/3' && x[3] === W1) && sheets['WO nets'].data.some((x) => x[0] === 'WOMQW001-03/3' && x[3] === 'WN-3x4FT-WH'));
  const step = (id, code, act, extra) => call({ t: MG, events: [Object.assign({ id, type: 'WOSTEP', code, act, t: now() }, extra || {})] });
  const row = (code) => sheets['WO nets'].data.find((x) => x[0] === code);
  step('v27-s1', 'WOMQW001-01/3', 'RECV'); step('v27-s2', 'WOMQW001-01/3', 'DONE');
  expect('v27: Cutting done: the window net waits for Stitching', row('WOMQW001-01/3')[4] === 1);
  r = step('v27-s3', 'WOMQW001-01/3', 'BACK', { to: 0, reason: 'Cut wrong' });
  expect('v27: back to Cutting works', !r.refused.length && row('WOMQW001-01/3')[4] === 0);
  ['a', 'b'].forEach((k) => { step('v27-c' + k + '1', 'WOMQW001-01/3', 'RECV'); step('v27-c' + k + '2', 'WOMQW001-01/3', 'DONE'); });
  expect('v27: Stitching done jumps to Packing (no Stitch sides or Final finishing)', row('WOMQW001-01/3')[4] === 4);
  r = step('v27-s4', 'WOMQW001-01/3', 'BACK', { to: 2, reason: 'Other' });
  expect('v27: a window net cannot go back to Stitch sides', r.refused.length === 1);
  step('v27-p1', 'WOMQW001-01/3', 'RECV'); step('v27-p2', 'WOMQW001-01/3', 'DONE');
  const before = get(MG).stock[W1];
  r = step('v27-r1', 'WOMQW001-01/3', 'RACKIN', { loc: 'IR-C1-R3' });
  g = get(MG);
  expect('v27: Rack-in into the window box: stock and the box go up', !r.refused.length && g.stock[W1] === before + 1 && row('WOMQW001-01/3')[5] === 'racked');
  r = call({ t: MG, events: [{ id: 'v27-sh', type: 'WOSHORT', net: 'WN-90x120-GR', netName: '90x120 Grey', qty: 25, owed: 3, t: now() }] });
  expect('v27: a short window pick list line goes to production as WOMQW002, labels not printed', !r.refused.length && sheets['Work orders'].data.some((x) => x[0] === 'WOMQW002' && x[18] === 'wait' && x[19] === 3));
  r = call({ action: 'wocreate', t: MG, req: 'v27-d1', orders: [{ lines: [{ net: 'DN-210x105-GR', qty: 1 }] }] });
  expect('v27: door orders keep their own numbers', r.ok && /^WOMQD\d{3}$/.test(r.orders[0].id));
  props.WIN_RACKS = 'Managers';
  r = call({ action: 'wocreate', t: WKR, req: 'v27-wk', orders: [{ lines: [{ net: W1, qty: 1 }] }] });
  expect('v27: window orders follow the window racks switch', !r.ok);
  props.WIN_RACKS = 'Everyone';
  if (resetWas) props.RESET_AT = resetWas;
}

console.log(failed ? failed + ' FAILED' : 'All sheet tests passed.');
process.exit(failed ? 1 : 0);
