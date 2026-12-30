/**
 * ArmorX Inventory — Google Sheet backend.
 * Paste this into the sheet's Apps Script editor (Extensions → Apps Script), run setup() once,
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 *
 * The app sends every scan here. This script writes it to the "Scans" tab and keeps
 * "Batches", "Stock" and "Workers" up to date, so every station and every person sees the same numbers.
 *
 * Sign-in (version 5): nobody reads or writes anything without signing in with their employee number and PIN.
 * PINs live in the Workers tab, stored only as a hash. To set a PIN, type 4 digits in the "New PIN" column:
 * the script replaces it with the hash within a minute. Level (Worker, Manager, Admin) and Active (Yes/No)
 * are in the same tab. No PIN, password or key is in this code.
 */

// Version 4 (11 Nov 2026): undo the last scan, reasons on count changes, box count (opening count).
// Version 5 (11 Nov 2026): PIN sign-in, levels, lockout after wrong PINs. The old access key is no longer used.
// Version 6 (11 Nov 2026): put away (BOXADD adds nets to a box count instead of replacing it).
// Version 7 (11 Nov 2026): put away changes stock straight away ("Put away" tab keeps how many went in each box),
//   Owner level, reset inventory to zero (Owner only, snapshot first, scan log kept).
// Version 8 (11 Nov 2026): number per box ("In boxes" tab, was "Put away"): change one box's number, Excel upload,
//   picks and rack-ins keep it up to date; daily snapshot (kept 30 days) and restore from any snapshot (Admin).
// Version 9 (22 Nov 2026): pick lists. The manager presses Final on a pick list and the whole list comes off stock at once
//   (PICKLIST, "Pick lists" tab); pickers' scans then only tick the lines off and take the nets off the box (PICKED);
//   nets not picked can go back to stock (PICKBACK). The read also gives how many of each net went out today.
// Version 10 (22 Nov 2026): the top of the racks is kept as full boxes (25 each) and part boxes. "In boxes" and "Counts"
//   get a "Part boxes" column for TOP (e.g. "22,14"); full boxes = (nets on top - part boxes) / 25, so old TOP numbers
//   need no change: they show as full boxes. Box recount (BOXCOUNT) is for managers. No limits on any number.
// Version 11 (23 Nov 2026): pick lists get a number for the day (#1, #2 ...). Final can keep stock as it is ("No, don't remove":
//   Stock column "kept"; the pickers' OUT takes the nets off). A manager can undo Final before anything is picked (PICKUNDO:
//   nets back to stock, the list is marked "undone"). A picker confirms "Picking done" (PICKDONE: Done by / Done at, no number changes).
//   "Yes, remove from stock" now also takes the nets off the boxes at Final (Stock column "boxes", From = which boxes, e.g.
//   "AR-C3-R5:1,TOP:2"), so the box numbers go down at once; the pickers' OUT then only ticks the list. Older lists ("off") work as before.
// Version 12 (23 Nov 2026): door work orders (WOMQD). One label per net (WOMQD045-07/20), scanned at every step: Cutting,
//   Stitch base, Stitch sides, Final finishing, Packing (each Received, then Done), then Rack-in (net, then box: adds stock like IN).
//   Tabs "Work orders" (one row per order), "WO nets" (one row per net, where it is now), "Production" (every scan, never deleted)
//   and "Production daily" (per person, per step, per day: the numbers for the managers). Reject, send back for rework,
//   manager fixes and whole-order steps, reprint (the old label stops working), due times, label printing rights (today, 7 days, 1 month, 6 months; v28).
// Version 13 (23 Nov 2026): a manager or the owner deletes work orders: one, the ones ticked, or all (WODELETE, reason needed).
//   The order, its nets (labels stop working) and, if chosen, its step history and the people's numbers for it go. Nets already
//   racked in can come off stock and their box again (if chosen). Every deleted row is kept in the "WO deleted" tab first.
// Version 14 (23 Nov 2026): one work order can hold many sizes and colours (e.g. 16 for one FBA shipment). An order has a purpose
//   (Rack, Top, FBA, Bulk buyer, Hold), a comment and an FBA shipment ID or buyer name. After Packing a net is packed, not stock.
//   Its last scan follows where it goes: Rack or Top = scan the box and stock goes up (as before); FBA, Bulk or Hold = "Ready"
//   (READY: kept apart, never in stock), then "Shipped" (SHIP) when it leaves. A manager can move ready nets to the racks
//   (stock goes up then) and change where an order goes (WODEST). New columns: Work orders Purpose, Ref, Lines, Ready, Shipped;
//   WO nets Dest, Ref. Old orders have no purpose: they go to the rack, as before.
// Version 15 (2 Dec 2026): a short pick list line can send nets to production (WOSHORT, WOPRINTED).
// Version 16 (2 Dec 2026): easier fixes. "Picking done" can close a list (PICKDONE all: every line picked; a "don't remove" list
//   takes the nets off stock and the boxes then). A manager deletes a pick list at any time (PICKDEL: the nets not picked go back
//   to stock and their boxes; picked nets stay off). A manager undoes any scan from the Scan log (UNDO, refused if already undone).
//   IN from the top of the racks into a rack box moves nets (MOVE: box up, top down, stock total unchanged).
//   A manager removes waiting box recounts before Apply (COUNTDROP).
// Version 17 (2 Dec 2026): custom size orders (pilot). The app reads the order sheet the team keeps (Website and Amazon tabs, read
//   only, never names, phones or addresses). Rows marked Ready in the Production column are checked (unit, colour, door or window,
//   a door higher than wide, quantities) and a manager, or someone with label printing today, sends them to production: one work order
//   per customer order (C + order number, purpose Custom), one Small label per net. Doors go through the 5 door steps, windows through
//   Cutting, Stitching, Packing. After Packing a custom net is "Ready to ship" (never stock), then Shipped. The app writes where the
//   order is into an "App status" column at the end of the order sheet. Work orders get a "Custom" column.
// Version 18 (2 Dec 2026, pilot feedback): everything sent together is ONE custom work order CW001, CW002 ... (doors and windows
//   counted inside); each net keeps its barcode (order number + net number). A manager takes single nets out of it (WONETDEL, reason;
//   a customer order with no net left can be sent again). Version 17 pilot orders (C6128 ...) keep working.
// Version 19 (6 Dec 2026, team feedback): a manager marks a work order complete when its nets were made and put into stock by
//   hand without scanning (WOCLOSE, reason needed). The nets still in production are closed ("completed by hand"); stock does not
//   change. A closed net can be put back at a step with Change (WOSET).
// Version 20 (6 Dec 2026, owner plan "Custom order changes and left-over nets"): the order sheet's Production column takes
//   Change (the customer changed size, colour or ship date after the order was sent). The app also compares the sheet with what
//   it sent; both must agree. "Make new labels" (cuschange) gives the changed nets new barcodes (never used before) and CH1, CH2 on
//   the label; the old labels stop working. Left-over custom nets (WOLEFT, Manager): kept with where they sit, or scrapped; a
//   kept one that fits a new custom order (same or 1-2 inches bigger) is offered when sending and can be used for it.
// Version 21 (7 Dec 2026): same size either way round. Version 22 (9 Dec 2026): feet print as written, barcodes kept as text.
// Version 23 (13 Dec 2026, owner plan "Replace packing and production Excels with the app"): Amazon orders, built hidden (Trial:
//   only the Owner sees it). The office PC sends Amazon's Easy Ship and Unshipped reports when someone taps Refresh (amazonFeed,
//   checked with a feed key kept in Script Properties; only the columns the app needs are kept, never names, phones or addresses).
//   Pack: stickers for the parcels in the order the shipping labels were scanned, then Hand over (AMZHAND) at pickup, which marks
//   ready custom nets Shipped. Make: window nets to make for the chosen ship dates go to production as one AW work order with labels
//   (amzsend). In Trial the work orders, labels and hand over are the Owner's only, nothing is shipped and the order sheet is never written.
// Version 24 (13 Dec 2026): the office PC sends Unshipped only (no restricted role); the team loads any Amazon report as a file from
//   any PC. amazonFeedWanted asks only for the reports still missing and not for one the PC said it cannot get (until the next Refresh);
//   each report keeps who brought it (office PC or a person) and its own failure, so each tab is green on its own report.
// Version 25 (14 Dec 2026, team ask): tapping Fix on a custom order whose sheet changed without Change opens a pop-up in the app:
//   Real change (the app writes Change into the Production column itself and makes the CH labels; a started net whose size
//   changed: recut it, or make it again and keep the old net as a left-over), Sheet mistake or Replacement (the sent nets carry
//   on as they are; the App status column tells the order team). A reason is always needed (cusfix). Who: managers, and the
//   people a manager gives Fix rights to (WOFIXRIGHT, kept until taken away).
// Version 26 (19 Dec 2026, owner plan "Window racks in the app", phase 1): window and exhaust nets on racks E-N and inside O-Q.
//   Their stock uses the same tabs as doors (Stock, In boxes, Counts, Scans: net id WN-..., box code e.g. IR-C1-R3).
//   Window racks switch (Owner, Settings): Off (only the Owner), Managers or Everyone; window nets (WN-) are refused for the others.
//   Feedback from the app (FEEDBACK events, any signed-in person; "Feedback" tab, a manager sets its status) and how the app is used
//   (USAGE events: page opens, main actions and refusals per person per day, "Usage daily" tab; the Owner and admins read it).
// Version 27 (19 Dec 2026, window racks phases 2 and 3): pick lists take window and exhaust nets (WN- lines; refused for people the
//   Window racks switch leaves out). Window work orders WOMQW001 ... (their own numbers next to WOMQD): one order holds door nets or
//   window/exhaust nets, never both; a window net goes Cutting, Stitching, Packing (as a custom window), then Rack-in (its box or the top
//   above its side), Ready or Shipped like doors. A short pick list line of a window net can send it to production (WOSHORT).
// Version 28 (19 Dec 2026, owner): label printing rights with a timeline. A manager gives them for today, 7 days, 1 month or 6 months
//   (WORIGHT days: 1, 7, 30, 182) and takes them back any time; the app shows who has them and until when.
// Version 29 (23 Dec 2026, team feedback): Amazon Pack keeps every printed packing sticker (AMZPRINT, "Amazon printed" tab: tracking,
//   order and the sticker text the app made). The app compares it with the order sheet now, so a manager sees a parcel whose custom order
//   changed after its sticker was printed, or an order with a new shipping label, and prints that one sticker again. No stock change.
// Version 30 (28 Dec 2026, owner): the order sheet's Product Type says Door Classic or Door Premium. Door Premium makes a PREMIUM DOOR NET
//   label (packing adds the extra), Door Classic a CLASSIC DOOR NET, whatever the colour or note says; a plain Door is read as before.
// Version 31 (30 Dec 2026, team ask): Custom size orders lists the orders on hold (order number, ship date, sizes and the
//   "Amazon seller Note" column as the reason) when "N on hold" is tapped. Read only; nothing private leaves the sheet.
var VERSION = 31;
var TOP_BOX = 25;          // a full box on top of the racks holds 25 nets
var SNAP_TABS = ['Stock', 'Boxes', 'Counts', 'In boxes', 'Pick lists']; // what a snapshot copies and a reset or restore replaces
var KEEP_DAYS = 30;          // daily snapshots kept this long
var SIGNIN_DAYS = 30;       // a phone stays signed in this long
var MAX_TRIES = 5;          // wrong PINs in a row before the badge is locked
var LOCK_MIN = 15;          // first lock; doubles with every further lock, up to one day
var LEVELS = ['Worker', 'Manager', 'Admin', 'Owner']; // Owner = the business owner: everything an admin can do, plus reset
// Scan types that need more than Worker level. Everything else (production steps, rack-in, IN, OUT, pick, refill,
// empty, swap, returns, undo of your own scan) is open to every signed-in worker.
var NEEDS = { WOLEFT: 'Manager', WOCLOSE: 'Manager', WONETDEL: 'Manager', WOSHORT: 'Manager', WODEST: 'Manager', WODELETE: 'Manager', WOBULK: 'Manager', WOSET: 'Manager', WODUE: 'Manager', WORIGHT: 'Manager', WOFIXRIGHT: 'Manager', BATCH: 'Manager', COUNT: 'Manager', BOXCOUNT: 'Manager', COUNTDONE: 'Manager', PICKLIST: 'Manager', PICKBACK: 'Manager', PICKUNDO: 'Manager', PICKDEL: 'Manager', COUNTDROP: 'Manager', BOXSET: 'Manager', BOXQTY: 'Manager', WORKER: 'Admin', RESTORE: 'Admin', RESET: 'Owner' };

var STAGES = ['Label printed', 'Cutting', 'Stitching · base', 'Stitching · sides', 'Final finishing', 'Packing', 'On rack'];
var TABS = {
  Scans:   ['Event ID', 'Time', 'Type', 'Worker ID', 'Worker', 'Batch', 'Net ID', 'Net', 'Qty', 'Rejected', 'Box', 'Note', 'Station', 'Reason'],
  Batches: ['Batch', 'Net ID', 'Net', 'Qty', 'Good', 'Current step', 'Step no', 'Created', 'Created by', 'Box',
            'Cutting by', 'Cutting at', 'Base by', 'Base at', 'Sides by', 'Sides at', 'Finish by', 'Finish at', 'Packing by', 'Packing at', 'Rack-in by', 'Rack-in at', 'Rejected total'],
  Stock:   ['Net ID', 'Net', 'On hand', 'Last change', 'Last change at'],
  Workers: ['Badge', 'Name', 'Main step', 'Level', 'Active', 'New PIN', 'PIN hash', 'Wrong tries', 'Locked until', 'Last sign-in'],
  Boxes:   ['Box', 'State', 'Net ID', 'Batch', 'Made', 'Updated', 'By'],
  Counts:  ['Box', 'Net ID', 'Net', 'Qty', 'Counted at', 'By', 'Event ID', 'Part boxes'],
  'In boxes': ['Box', 'Net ID', 'Net', 'Qty', 'Updated', 'By', 'Event ID', 'Part boxes'],
  'Pick lists': ['List', 'Net ID', 'Net', 'Qty', 'Picked', 'Created', 'By', 'State', 'Updated', 'No', 'Stock', 'Note', 'Done by', 'Done at', 'From'],
  Snapshots: ['Snapshot', 'Time', 'By', 'Tab', 'Row'],
  'Work orders': ['Order', 'Net ID', 'Net', 'Qty', 'Created', 'By', 'Due', 'State', 'Finished', 'Racked', 'Rejected', 'Note', 'Request', 'Purpose', 'Ref', 'Lines', 'Ready', 'Shipped', 'Labels', 'Owed', 'Custom'],
  'WO nets': ['Code', 'Order', 'No', 'Net ID', 'Step', 'Status', 'Last by', 'Last at', 'Box', 'Label', 'Received at', 'Reworks', 'Cut by', 'Base by', 'Sides by', 'Finish by', 'Pack by', 'Note', 'Dest', 'Ref'],
  'WO nets done': ['Code', 'Order', 'No', 'Net ID', 'Step', 'Status', 'Last by', 'Last at', 'Box', 'Label', 'Received at', 'Reworks', 'Cut by', 'Base by', 'Sides by', 'Finish by', 'Pack by', 'Note', 'Dest', 'Ref'],
  Production: ['Event ID', 'Time', 'Worker ID', 'Worker', 'Order', 'Net code', 'Net', 'Step', 'Action', 'Minutes', 'Box', 'Reason', 'Caused by', 'Entered by', 'Station', 'Before', 'After', 'Undone'],
  'WO deleted': ['Deleted at', 'By', 'Reason', 'Tab', 'Row'],
  'Left-overs': ['ID', 'Net ID', 'Net', 'From order', 'From net', 'Made', 'Kept at', 'State', 'Updated', 'By', 'Used for', 'Note'],
  'Production daily': ['Day', 'Worker ID', 'Worker', 'Step', 'Received', 'Done', 'Minutes', 'Timed', 'Rejects caused', 'Rework caused', 'First', 'Last'],
  // version 23: Amazon reports (latest copy only, the columns the app needs), what was sent to production, parcels handed over
  'Amazon waiting': ['order-id', 'tracking-id', 'expected-ship-date', 'sku', 'quantity-purchased', 'package-identifier', 'pickup-slot', 'order-item-id', 'verge-of-cancellation', 'verge-of-lateshipment'],
  'Amazon unshipped': ['order-id', 'order-item-id', 'purchase-date', 'promise-date', 'sku', 'quantity-purchased', 'quantity-to-ship', 'ship-service-level', 'is-prime', 'fulfilled-by', 'verge-of-cancellation', 'verge-of-lateshipment'],
  'Amazon picked up': ['order-id', 'tracking-id', 'picked-up-date', 'sku', 'quantity-purchased', 'current-shipment-status'],
  'Amazon sent': ['Time', 'By', 'Order', 'Item', 'SKU', 'Qty', 'Work order', 'Ship', 'Trial', 'Request'],
  'Amazon hand over': ['Event ID', 'Time', 'By', 'Tracking', 'Order', 'Day', 'Trial', 'Shipped nets', 'Undone'],
  'Amazon printed': ['Event ID', 'Time', 'By', 'Tracking', 'Order', 'Day', 'Trial', 'Sticker'],
  'Amazon log': ['Time', 'By', 'What'],
  // version 26: feedback from the app and how it is used
  Feedback: ['ID', 'Time', 'Badge', 'Level', 'Page', 'Kind', 'Text', 'App', 'Status', 'Updated', 'By', 'Reply'],
  'Usage daily': ['Day', 'Badge', 'Level', 'What', 'Count', 'Updated']
};
// In boxes: how many nets are in each box (or TOP), one row per box + net. Put away adds, a manager's box change or an
//   Excel upload sets it, picks take off, rack-in adds, box count Apply sets it. Stock (the total per net) already includes it.
// Snapshots: a copy of Stock, Boxes, Counts and In boxes: every day (DAY-...) and before every reset or restore.
// Counts: box count in progress (scan the shelf, type the number). Rows leave this tab when the manager presses Apply in the app.
// Layout v7: every box slot on racks A-C. "empty" boxes are on the refill list; Made drives first made, first shipped.

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var old = ss.getSheetByName('Put away'); // version 7 name
  if (old && !ss.getSheetByName('In boxes')) old.setName('In boxes');
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else if (sh.getLastColumn() < TABS[name].length) { // a newer version added columns: add their titles
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
    }
  });
  secret_();
  pins_();
  dailyTrigger_();
}
// Daily snapshot at about 23:00. Installing a trigger needs permission once (Google asks when you run setup).
function dailyTrigger_() {
  try {
    if (ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === 'dailySnapshot'; })) return;
    ScriptApp.newTrigger('dailySnapshot').timeBased().everyDays(1).atHour(23).create();
  } catch (err) {} // no permission yet: run setup from the editor once
}
function dailySnapshot() {
  var t = new Date(), day = Utilities.formatDate(t, Session.getScriptTimeZone(), 'yyyyMMdd');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var cut = Utilities.formatDate(new Date(t.getTime() - KEEP_DAYS * 864e5), Session.getScriptTimeZone(), 'yyyyMMdd');
    deleteWhere_('Snapshots', function (r) { var m = /^DAY-(\d{8})/.exec(String(r[0])); return m && (m[1] < cut || m[1] === day); });
    snapshot_('DAY-' + day, t, 'Daily copy');
    woArchive_(t);
  } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) { setup(); sh = ss.getSheetByName(name); }
  if (!HDR_OK_[name] && TABS[name] && sh.getLastRow() > 0 && sh.getLastColumn() < TABS[name].length) // a newer version added columns: add their titles
    sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
  if (!HDR_OK_[name] && TEXT_COLS_[name] && sh.getMaxRows) txt_(sh, name, 1, sh.getMaxRows());
  HDR_OK_[name] = true;
  return sh;
}
var HDR_OK_ = {};
// columns that hold net barcodes: kept as plain text, so a code such as 000002001 keeps its zeros (Google Sheets turns digits into a number) (version 22)
var TEXT_COLS_ = { 'WO nets': [1], 'WO nets done': [1], Production: [6], 'Left-overs': [5, 11], 'Amazon waiting': [1, 2, 3, 4, 5, 6, 7, 8], 'Amazon unshipped': [1, 2, 3, 4, 5], 'Amazon picked up': [1, 2, 3, 4], 'Amazon sent': [3, 4, 7], 'Amazon hand over': [1, 4, 5, 8], 'Amazon printed': [1, 4, 5, 8], 'Usage daily': [1] };
function txt_(sh, name, row, n) { (TEXT_COLS_[name] || []).forEach(function (c) { if (n > 0) sh.getRange(row, c, n, 1).setNumberFormat('@'); }); }
function rows_(name) {
  var sh = sheet_(name), n = sh.getLastRow();
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, TABS[name].length).getValues();
}
function findRow_(name, key) {
  var r = rows_(name);
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(key)) return { row: i + 2, values: r[i] };
  return null;
}
function workerName_(id) {
  var w = findRow_('Workers', id);
  return w ? w.values[1] : (id || '');
}

// ---------- sign-in ----------
// Workers columns: 0 Badge, 1 Name, 2 Main step, 3 Level, 4 Active, 5 New PIN, 6 PIN hash, 7 Wrong tries, 8 Locked until, 9 Last sign-in
function secret_() { // random secret for this sheet, kept in Script Properties (never in the code or the sheet)
  var pr = PropertiesService.getScriptProperties(), k = pr.getProperty('SIGNIN_SECRET');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); pr.setProperty('SIGNIN_SECRET', k); }
  return k;
}
function b64_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function pinHash_(badge, pin) {
  return b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret_() + '|' + badge + '|' + pin, Utilities.Charset.UTF_8));
}
function badge_(v) { // "78", "emp78", "EMP-078" -> "EMP-78"
  var m = /^(?:EMP)?-?\s*0*(\d{1,4})$/i.exec(String(v || '').trim());
  return m ? 'EMP-' + (m[1].length < 2 ? '0' + m[1] : m[1]) : String(v || '').trim().toUpperCase();
}
function pinText_(v) { // the sheet turns 0123 into 123: put the zeros back
  var t = String(v == null ? '' : v).trim();
  return /^\d{1,4}$/.test(t) ? ('0000' + t).slice(-4) : t;
}
function level_(r) { var l = String(r[3] || '').trim(); return LEVELS.indexOf(l) >= 0 ? l : 'Worker'; }
function active_(r) { return !/^(no|n|false|0|left|off)$/i.test(String(r[4]).trim()); }
function atLeast_(lvl, need) { return LEVELS.indexOf(lvl) >= LEVELS.indexOf(need || 'Worker'); }
// Hash any PIN typed into "New PIN" and clear the plain number. Runs on every read, so it takes effect within a minute.
var BAD_PIN = 'PIN must be 4 digits';
function pins_() {
  var sh = sheet_('Workers'), r = rows_('Workers');
  r.forEach(function (w, i) {
    if (!w[0] || String(w[5]).trim() === '' || String(w[5]) === BAD_PIN) return;
    var pin = pinText_(w[5]);
    if (!/^\d{4}$/.test(pin)) { sh.getRange(i + 2, 6).setValue(BAD_PIN); return; }
    sh.getRange(i + 2, 6, 1, 4).setValues([['', pinHash_(badge_(w[0]), pin), 0, '']]);
    w[5] = ''; w[6] = pinHash_(badge_(w[0]), pin);
  });
}
function sign_(badge, exp, hash) { return b64_(Utilities.computeHmacSha256Signature(badge + '|' + exp + '|' + hash, secret_())); }
// Signed token: badge.expiry.signature. It also signs the PIN hash, so a new PIN signs that person out everywhere.
function token_(badge, hash) { var exp = Date.now() + SIGNIN_DAYS * 864e5; return { t: badge + '.' + exp + '.' + sign_(badge, exp, hash), exp: exp }; }
// Returns the signed-in worker, or null. Checked on every read and write.
function auth_(t) {
  var p = String(t || '').split('.');
  if (p.length !== 3 || !(Number(p[1]) > Date.now())) return null;
  var w = findRow_('Workers', p[0]);
  if (!w || !active_(w.values) || !w.values[6] || sign_(p[0], p[1], w.values[6]) !== p[2]) return null;
  return { id: String(w.values[0]), name: String(w.values[1]), level: level_(w.values), row: w.row, exp: Number(p[1]) };
}
function login_(body) {
  pins_();
  var id = badge_(body.badge), pin = pinText_(body.pin), w = findRow_('Workers', id), nowMs = Date.now();
  var no = { ok: false, auth: true, v: VERSION, error: 'Wrong employee number or PIN.' };
  if (!w) return no;
  var r = w.values, sh = sheet_('Workers');
  if (!active_(r)) return no;
  var until = r[8] ? new Date(r[8]).getTime() : 0;
  if (until > nowMs) return { ok: false, auth: true, v: VERSION, locked: true, error: 'Too many wrong PINs. Try again after ' + Utilities.formatDate(new Date(until), Session.getScriptTimeZone(), 'HH:mm') + ', or ask your manager to unlock you.' };
  if (!r[6] || !/^\d{4}$/.test(pin) || pinHash_(id, pin) !== r[6]) {
    var tries = (Number(r[7]) || 0) + 1, lock = '';
    if (tries % MAX_TRIES === 0) lock = new Date(nowMs + Math.min(LOCK_MIN * Math.pow(2, tries / MAX_TRIES - 1), 1440) * 60000);
    sh.getRange(w.row, 8, 1, 2).setValues([[tries, lock]]);
    if (!r[6]) return { ok: false, auth: true, v: VERSION, error: 'No PIN set for you yet. Ask your manager.' };
    return lock ? { ok: false, auth: true, v: VERSION, locked: true, error: 'Too many wrong PINs. Locked for a while; ask your manager to unlock you.' }
      : { ok: false, auth: true, v: VERSION, error: 'Wrong employee number or PIN. ' + (MAX_TRIES - tries % MAX_TRIES) + ' tries left.' };
  }
  sh.getRange(w.row, 8, 1, 3).setValues([[0, '', new Date()]]);
  var tk = token_(id, r[6]);
  return { ok: true, v: VERSION, token: tk.t, exp: tk.exp, me: { id: id, name: String(r[1]), level: level_(r) } };
}
// Admin: add a person or change name, main step, level, active, PIN, or unlock. One person per call.
function admin_(me, body) {
  if (!atLeast_(me.level, 'Admin')) return { ok: false, error: 'Only an admin can change people.' };
  var p = body.person || {}, id = badge_(p.id);
  if (!/^EMP-\d+$/.test(id)) return { ok: false, error: 'Employee number should look like EMP-78.' };
  var sh = sheet_('Workers'), w = findRow_('Workers', id);
  if (!w) {
    if (!String(p.name || '').trim()) return { ok: false, error: 'Type a name for the new person.' };
    sh.appendRow([id, String(p.name).trim(), p.role || '', LEVELS.indexOf(p.level) >= 0 && (p.level !== 'Owner' || me.level === 'Owner') ? p.level : 'Worker', 'Yes', '', '', 0, '', '']);
    w = findRow_('Workers', id);
  }
  var r = w.values.slice(), owner = me.level === 'Owner';
  if (level_(r) === 'Owner' && !owner) return { ok: false, error: 'Only the owner can change the owner.' };
  if (p.level === 'Owner' && !owner) return { ok: false, error: 'Only the owner can give the Owner level.' };
  if (p.name != null && String(p.name).trim()) r[1] = String(p.name).trim();
  if (p.role != null) r[2] = p.role;
  if (p.level != null) { if (LEVELS.indexOf(p.level) < 0) return { ok: false, error: 'Level must be Worker, Manager, Admin or Owner.' }; r[3] = p.level; }
  if (p.active != null) r[4] = p.active ? 'Yes' : 'No';
  if (id === me.id && (level_(r) !== me.level || !active_(r))) return { ok: false, error: 'You cannot change your own level or switch yourself off.' };
  if (p.pin != null) {
    var pin = pinText_(p.pin);
    if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'PIN must be 4 digits.' };
    r[5] = ''; r[6] = pinHash_(id, pin); r[7] = 0; r[8] = '';
  }
  if (p.unlock) { r[7] = 0; r[8] = ''; }
  sh.getRange(w.row, 1, 1, TABS.Workers.length).setValues([r]);
  return { ok: true };
}
function person_(r, admin) {
  var o = { id: r[0], name: r[1], role: r[2] };
  if (admin) { o.level = level_(r); o.active = active_(r); o.pin = !!r[6]; o.locked = !!(r[8] && new Date(r[8]).getTime() > Date.now()); o.last = iso_(r[9]); }
  return o;
}

// ---------- read: every station pulls the shared state ----------
function doGet(e) {
  var p = (e && e.parameter) || {};
  WO_ = null;
  pins_();
  var me = auth_(p.t);
  if (!me) return json_({ ok: false, auth: true, v: VERSION, error: 'Please sign in.' });
  var mgr = atLeast_(me.level, 'Manager'), adm = atLeast_(me.level, 'Admin');
  if (p.snap) { // restore preview: what that snapshot holds (Admin)
    if (!adm) return json_({ ok: false, error: 'Only an admin can look at snapshots.' });
    var sr = snapRows_(String(p.snap)), st = {}, ib = [];
    sr.Stock.forEach(function (r) { st[r[0]] = Number(r[2]) || 0; });
    sr['In boxes'].forEach(function (r) { ib.push({ box: String(r[0]), net: String(r[1]), qty: Number(r[3]) || 0 }); });
    return json_({ ok: true, v: VERSION, snap: String(p.snap), stock: st, shelf: ib, boxes: sr.Boxes.length, counts: sr.Counts.length });
  }
  if (p.custom) return json_(cusList_(me)); // custom size orders in the order sheet (version 17)
  if (p.amz) return json_(amzRead_(me)); // Amazon orders (version 23)
  if (p.fb) return json_(fbRead_(me)); // feedback (version 26)
  if (p.usage) return json_(usageRead_(me, Number(p.usage) || 30)); // how the app is used (version 26)
  if (p.prod) { // one month of production per person, per step, per day (managers): the monthly download
    if (!mgr) return json_({ ok: false, error: 'Only a manager can download production numbers.' });
    return json_({ ok: true, v: VERSION, month: String(p.prod), daily: prodDaily_(function (d) { return d.indexOf(String(p.prod)) === 0; }) });
  }
  var stock = {};
  rows_('Stock').forEach(function (r) { stock[r[0]] = Number(r[2]) || 0; });
  var batches = rows_('Batches').map(function (r) {
    var o = { id: r[0], net: r[1], qty: Number(r[3]), good: Number(r[4]), stage: Number(r[6]), created: iso_(r[7]), by: r[8], loc: r[9] || null, steps: [] };
    for (var s = 1; s <= 6; s++) o.steps.push({ by: r[8 + s * 2], at: iso_(r[9 + s * 2]) });
    return o;
  });
  var workers = rows_('Workers').filter(function (r) { return r[0] && (adm || active_(r)); }).map(function (r) { return person_(r, adm); });
  var scans = rows_('Scans');
  if (!mgr) scans = scans.filter(function (r) { return String(r[3]) === me.id; }); // workers see only their own scans
  var log = scans.slice(-300).reverse().map(function (r) {
    return { id: r[0], t: iso_(r[1]), type: r[2], who: r[3], wo: r[5], net: r[6], qty: r[8] === '' ? null : Number(r[8]), loc: r[10], note: r[11] };
  });
  var rates = {};
  var nets = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Nets');
  if (mgr && nets && nets.getLastRow() > 1) nets.getRange(2, 1, nets.getLastRow() - 1, 4).getValues().forEach(function (r) { if (r[0]) rates[r[0]] = Number(r[3]) || 0; });
  var boxes = {};
  rows_('Boxes').forEach(function (r) { if (r[0]) boxes[r[0]] = { state: r[1] || 'full', net: r[2] || '', wo: r[3] || '', made: iso_(r[4]) || null, at: iso_(r[5]), by: r[6] || '' }; });
  var counts = rows_('Counts').filter(function (r) { return r[0] && r[1]; }).map(function (r) { var o = { box: String(r[0]), net: String(r[1]), qty: Number(r[3]) || 0, at: iso_(r[4]), by: r[5] }; if (String(r[7])) o.parts = parts_(r[7]); return o; });
  var shelf = rows_('In boxes').filter(function (r) { return r[0] && r[1]; }).map(function (r) { var o = { box: String(r[0]), net: String(r[1]), qty: Number(r[3]) || 0, at: iso_(r[4]), by: r[5] }; if (String(r[7])) o.parts = parts_(r[7]); return o; });
  var tz = Session.getScriptTimeZone(), day = Utilities.formatDate(new Date(), tz, 'yyyyMMdd'), isDay = function (v) { return v && typeof v.getTime === 'function' && Utilities.formatDate(v, tz, 'yyyyMMdd') === day; };
  var picks = rows_('Pick lists').filter(function (r) { return r[0] && r[1] && String(r[7]) !== 'undone' && (String(r[7]) !== 'done' || isDay(r[8]) || isDay(r[5])); }).map(function (r) {
    return { list: String(r[0]), net: String(r[1]), qty: Number(r[3]) || 0, picked: Number(r[4]) || 0, created: iso_(r[5]), by: r[6], state: String(r[7] || 'open'),
      no: Number(r[9]) || 0, keep: String(r[10]) === 'kept', boxed: String(r[10]) === 'boxes', note: String(r[11] || ''), doneBy: String(r[12] || ''), doneAt: iso_(r[13]), from: from_(r[14]) };
  });
  var today = {}; // what went out of stock today, per net: picks and FBA, plus pick lists made final today
  rows_('Scans').forEach(function (r) {
    if ((r[2] !== 'OUT' && r[2] !== 'FBA') || !r[6] || !isDay(r[1]) || String(r[11]).indexOf(' · UNDONE') >= 0) return;
    today[r[6]] = (today[r[6]] || 0) + (Number(r[8]) || 0);
  });
  rows_('Pick lists').forEach(function (r) { if (r[1] && isDay(r[5]) && String(r[7]) !== 'undone' && String(r[10]) !== 'kept') today[r[1]] = (today[r[1]] || 0) + (Number(r[3]) || 0); }); // kept lists go out through OUT
  return json_({ ok: true, v: VERSION, me: { id: me.id, name: me.name, level: me.level, exp: me.exp }, stock: stock, batches: batches, workers: workers, log: log, rates: rates, boxes: boxes, counts: counts, shelf: shelf, picks: picks, outToday: today, resetAt: resetAt_(), snaps: atLeast_(me.level, 'Admin') ? snapList_() : [], wo: woRead_(me), amz: amzBrief_(me), win: winMode_(), fbNew: mgr ? fbNew_() : 0, at: new Date().toISOString() });
}
function snapList_() { // newest first: id, time, by, rows
  var o = {}, order = [];
  rows_('Snapshots').forEach(function (r) { var id = String(r[0]); if (!id) return; if (!o[id]) { o[id] = { id: id, t: iso_(r[1]), by: r[2], rows: 0 }; order.push(id); } if (r[3] !== '(nothing)') o[id].rows++; });
  return order.reverse().map(function (id) { return o[id]; });
}
function snapRows_(id) { // the rows of one snapshot, by tab (old 'Put away' rows count as In boxes)
  var out = {}; SNAP_TABS.forEach(function (n) { out[n] = []; });
  rows_('Snapshots').forEach(function (r) { if (String(r[0]) !== id || !r[4]) return; var tab = r[3] === 'Put away' ? 'In boxes' : r[3]; if (out[tab]) out[tab].push(JSON.parse(r[4])); });
  return out;
}
function iso_(v) { return (v && typeof v.getTime === 'function') ? new Date(v.getTime()).toISOString() : (v ? String(v) : ''); }

// ---------- write: the app posts a list of scan events ----------
function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad JSON' }); }
  if (body && body.action === 'amazonFeedWanted') return json_(amzFeed_(body)); // the office PC asks every 20 s: no lock needed
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'login') return json_(login_(body));
    if (/^amazonFeed/.test(String(body.action || ''))) return json_(amzFeed_(body)); // the office PC (feed key, no sign-in)
    var me = auth_(body.t);
    if (!me) return json_({ ok: false, auth: true, v: VERSION, error: 'Please sign in.' });
    if (body.action === 'admin') return json_(admin_(me, body));
    WO_ = null;
    if (body.action === 'wocreate') { var cr = woCreate_(me, body); woFlush_(); return json_(cr); }
    if (body.action === 'cussend') { var cs = cusSend_(me, body); woFlush_(); return json_(cs); }
    if (body.action === 'cuschange') { var cc = cusChange_(me, body); woFlush_(); return json_(cc); }
    if (body.action === 'cusfix') { var cf = cusFix_(me, body); woFlush_(); return json_(cf); }
    if (body.action === 'cusconfig') return json_(cusConfig_(me, body));
    if (body.action === 'winracks') return json_(winSet_(me, body)); // version 26
    if (body.action === 'fbstatus') return json_(fbStatus_(me, body)); // version 26
    if (/^amz/.test(String(body.action || ''))) { var am = amzAction_(me, body); woFlush_(); return json_(am); } // Amazon orders (version 23)
    var scans = rows_('Scans'), seen = {}, mine = {};
    scans.slice(-2000).forEach(function (r) { seen[r[0]] = true; });
    woSeen_(seen, mine); // work order scans live in the Production tab
    var when = {}, resetAt = resetAt_() ? new Date(resetAt_()).getTime() : 0;
    scans.slice(-500).forEach(function (r) { mine[r[0]] = String(r[3]); when[r[0]] = r[1] ? new Date(r[1]).getTime() : 0; });
    var done = [], refused = [];
    (body.events || []).forEach(function (ev) {
      if (!ev || !ev.id) return;
      if (!seen[ev.id]) {
        if (ev.type === 'FEEDBACK' || ev.type === 'USAGE') { // version 26: kept in their own tabs, never in Scans
          var fw = ev.type === 'FEEDBACK' ? fbAdd_(ev, me) : usageAdd_(ev, me);
          if (fw) refused.push({ id: ev.id, type: ev.type, why: fw });
          seen[ev.id] = true; done.push(ev.id); return;
        }
        var why = allowed_(me, ev, mine) || beforeReset_(ev, when, resetAt);
        if (!why && /^AMZ/.test(ev.type)) { // hand over at pickup (version 23)
          why = amzEvent_(ev, me, body.station || '');
          if (!why) { seen[ev.id] = true; mine[ev.id] = me.id; done.push(ev.id); return; }
        }
        if (!why && /^WO/.test(ev.type)) { // work orders: checked against where the net is now, so nothing is done twice
          why = woApply_(ev, me, body.station || '');
          if (!why) { seen[ev.id] = true; mine[ev.id] = me.id; done.push(ev.id); return; }
        }
        if (why) { refused.push({ id: ev.id, type: ev.type, why: why }); done.push(ev.id); return; }
        if (ev.type === 'WORKER') ev.by = me.id; else ev.who = me.id; // the name on every scan is the person signed in
        apply_(ev, body.station || ''); seen[ev.id] = true; mine[ev.id] = me.id;
      }
      done.push(ev.id);
    });
    woFlush_();
    return json_({ ok: true, saved: done, refused: refused });
  } finally {
    lock.releaseLock();
  }
}
// null = allowed, otherwise the reason it is refused
function allowed_(me, ev, mine) {
  var need = NEEDS[ev.type];
  if (/^WN-/.test(String(ev.net || '')) && !winCan_(me)) return 'Window racks are not open yet.';
  if (ev.lines && ev.lines.some && ev.lines.some(function (l) { return l && /^WN-/.test(String(l.net || '')); }) && !winCan_(me)) return 'Window racks are not open yet.'; // a pick list with window nets
  if (need && !atLeast_(me.level, need)) return 'Only a ' + need.toLowerCase() + ' can do ' + ev.type + '.';
  if (ev.type === 'UNDO' && !atLeast_(me.level, 'Manager') && ev.undoes && mine[ev.undoes] !== me.id) return 'You can undo only your own scans.';
  if (ev.type === 'UNDO' && ev.undoes) { var o = findRow_('Scans', ev.undoes); if (o && String(o.values[11]).indexOf(' · UNDONE') >= 0) return 'That scan was already undone.'; }
  return null;
}

// After a reset, scans made before it (a phone that was offline, or an undo of an old scan) must not bring old numbers back.
function beforeReset_(ev, when, resetAt) {
  if (!resetAt || ev.type === 'WORKER' || /^AMZ/.test(ev.type)) return null; // hand over at pickup never changes stock
  if (/^WO/.test(ev.type) && !((ev.type === 'WOSTEP' || ev.type === 'WOBULK') && ev.act === 'RACKIN')) return null; // production steps do not change stock; only a rack-in does
  if (ev.t && new Date(ev.t).getTime() < resetAt) return 'This scan was made before the inventory was reset, so it was not saved.';
  if (ev.type === 'UNDO' && ev.undoes && when[ev.undoes] != null && when[ev.undoes] < resetAt) return 'That scan was before the reset, so it cannot be undone.';
  return null;
}
function resetAt_() { return PropertiesService.getScriptProperties().getProperty('RESET_AT') || ''; }

function apply_(ev, station) {
  var t = ev.t ? new Date(ev.t) : new Date();
  if (ev.type === 'WORKER') {
    var w = findRow_('Workers', ev.who);
    if (w) sheet_('Workers').getRange(w.row, 2, 1, 2).setValues([[ev.name, ev.role]]);
    else sheet_('Workers').appendRow([ev.who, ev.name, ev.role, 'Worker', 'Yes', '', '', 0, '', '']);
    return;
  }
  sheet_('Scans').appendRow([ev.id, t, ev.type, ev.who || '', workerName_(ev.who), ev.wo || '', ev.net || '', ev.netName || '',
    ev.qty == null ? '' : ev.qty, ev.rej || '', ev.loc || '', ev.note || '', station, ev.reason || '']);

  if (ev.type === 'BATCH') {
    if (!findRow_('Batches', ev.wo)) {
      var row = [ev.wo, ev.net, ev.netName || '', ev.qty, ev.qty, STAGES[0], 0, t, ev.who || 'Manager', ''];
      for (var i = 0; i < 12; i++) row.push('');
      row.push(0);
      sheet_('Batches').appendRow(row);
    }
  } else if (ev.type === 'STAGE' || ev.type === 'IN') {
    var b = findRow_('Batches', ev.wo);
    if (b) {
      var stage = ev.type === 'IN' ? 6 : Number(ev.stage);
      var sh = sheet_('Batches');
      sh.getRange(b.row, 5, 1, 3).setValues([[ev.qty, STAGES[stage], stage]]);
      sh.getRange(b.row, 9 + stage * 2, 1, 2).setValues([[workerName_(ev.who), t]]);
      if (ev.type === 'IN') sh.getRange(b.row, 10).setValue(ev.loc || '');
      if (ev.rej) sh.getRange(b.row, 23).setValue((Number(b.values[22]) || 0) + Number(ev.rej));
    }
    if (ev.type === 'IN') { stock_(ev.net, ev.netName, Number(ev.qty), 'add', 'Rack-in ' + ev.wo, t); countAdd_(ev.loc === '2F' ? 'TOP' : ev.loc, ev.net, ev.netName, Number(ev.qty), false, t, ev.who, ev.id, 'In boxes'); if (isTop_(ev.loc)) topParts_(ev.net); }
    if (ev.type === 'IN' && ev.loc && ev.loc !== '2F' && ev.loc !== 'TOP') box_(ev.loc, 'full', ev.net, ev.wo, ev.made, t, ev.who);
  } else if (ev.type === 'SWAP') {
    var from = findRow_('Boxes', ev.loc);
    var v = from ? from.values : [ev.loc, 'full', ev.net || '', '', ev.made || ''];
    if (ev.to) box_(ev.to, 'full', v[2], v[3], v[4], t, ev.who);
    box_(ev.loc, 'empty', '', '', '', t, ev.who);
  } else if (ev.type === 'REFILL') {
    box_(ev.loc, 'full', ev.net || '', ev.wo || '', ev.made || '', t, ev.who);
  } else if (ev.type === 'EMPTY') {
    box_(ev.loc, 'empty', '', '', '', t, ev.who);
  } else if (ev.type === 'ADJUST') {
    var b2 = findRow_('Batches', ev.wo);
    if (b2) {
      var sh2 = sheet_('Batches');
      sh2.getRange(b2.row, 5).setValue(ev.qty);
      sh2.getRange(b2.row, 23).setValue((Number(b2.values[22]) || 0) + (Number(ev.rej) || 0));
    }
  } else if (ev.type === 'OUT' || ev.type === 'FBA') {
    stock_(ev.net, ev.netName, -Number(ev.qty), 'add', ev.type, t);
    if (ev.loc) takeOff_(ev.loc, ev.net, Number(ev.qty), t, ev.who, ev.id);
    if (isTop_(ev.loc)) topParts_(ev.net, ev.partAdd, ev.partDel);
  } else if (ev.type === 'RETURN') {
    stock_(ev.net, ev.netName, Number(ev.qty), 'add', 'Return', t);
    if (ev.loc) countAdd_(ev.loc === '2F' ? 'TOP' : ev.loc, ev.net, ev.netName, Number(ev.qty), false, t, ev.who, ev.id, 'In boxes');
  } else if (ev.type === 'COUNT') {
    stock_(ev.net, ev.netName, Number(ev.qty), 'set', 'Count', t);
  } else if (ev.type === 'UNDO') {
    undo_(ev, t);
  } else if (ev.type === 'BOXCOUNT') {
    count_(ev.loc === '2F' ? 'TOP' : ev.loc, ev.net, ev.netName, ev.qty, t, ev.who, ev.id, ev.parts);
  } else if (ev.type === 'BOXADD') { // put away: stock goes up now; the Put away tab keeps the number per box
    var q = Number(ev.qty) || 0;
    countAdd_(ev.loc, ev.net, ev.netName, q, false, t, ev.who, ev.id, 'In boxes');
    stock_(ev.net, ev.netName, q, 'add', 'Put away ' + (ev.loc || ''), t);
    if (isTop_(ev.loc)) topParts_(ev.net, ev.partAdd, ev.partDel);
    if (ev.loc && ev.loc !== 'TOP' && ev.loc !== '2F') {
      var bx = findRow_('Boxes', ev.loc);
      if (bx && bx.values[1] === 'empty') box_(ev.loc, 'full', ev.boxNet || '', '', '', t, ev.who);
    }
  } else if (ev.type === 'BOXQTY') { // a manager sets one box's number (or an Excel upload row): stock moves by the difference
    boxQty_(ev, t);
  } else if (ev.type === 'PICKLIST') { // Final: the whole list comes off stock now, once
    pickList_(ev, t);
  } else if (ev.type === 'PICKED') { // a picker took nets of the list: tick the line, take them off the box; stock already went down at Final
    pickLine_(ev.list, ev.net, Number(ev.qty) || 0, 0, t);
    if (ev.loc) takeOff_(ev.loc, ev.net, Number(ev.qty) || 0, t, ev.who, ev.id);
    if (isTop_(ev.loc)) topParts_(ev.net, ev.partAdd, ev.partDel);
  } else if (ev.type === 'PICKBACK') { // not picked after all: off the list; back to stock when the nets are still there
    var bq = Number(ev.qty) || 0;
    pickLine_(ev.list, ev.net, 0, -bq, t);
    if (ev.restock && bq) stock_(ev.net, ev.netName, bq, 'add', 'Back from pick list ' + ev.list, t);
    if (ev.restock && bq && ev.backTo) countAdd_(ev.backTo === '2F' ? 'TOP' : ev.backTo, ev.net, ev.netName, bq, false, t, ev.who, ev.id, 'In boxes'); // a list that took it off the box: back in the box
  } else if (ev.type === 'PICKUNDO') { // a manager undoes Final: nets back to stock (unless it kept stock), list marked undone
    pickUndo_(ev, t);
  } else if (ev.type === 'PICKDONE') { // a picker says the list is picked: who and when; with "all" it also closes the list
    pickDone_(ev, t);
  } else if (ev.type === 'PICKDEL') { // a manager deletes a list: nets not picked go back to stock and their boxes
    pickDel_(ev, t);
  } else if (ev.type === 'MOVE') { // nets moved from one place to another (top of the racks into a rack box): stock total stays
    var mq = Number(ev.qty) || 0, mf = ev.from === '2F' ? 'TOP' : ev.from;
    if (mq > 0 && mf && ev.loc) {
      takeOff_(mf, ev.net, mq, t, ev.who, ev.id);
      if (isTop_(mf)) topParts_(ev.net, ev.partAdd, ev.partDel);
      countAdd_(ev.loc === '2F' ? 'TOP' : ev.loc, ev.net, ev.netName, mq, false, t, ev.who, ev.id, 'In boxes');
      if (!isTop_(ev.loc)) { var mb = findRow_('Boxes', ev.loc); if (mb && mb.values[1] === 'empty') box_(ev.loc, 'full', ev.boxNet || '', '', '', t, ev.who); }
    }
  } else if (ev.type === 'RESTORE') {
    restore_(ev, t);
  } else if (ev.type === 'RESET') {
    reset_(ev, t);
  } else if (ev.type === 'BOXSET') {
    box_(ev.loc, ev.state || 'full', ev.net, ev.wo, ev.made, t, ev.who);
  } else if (ev.type === 'COUNTDROP') { // a manager removes waiting box recounts before Apply: nothing else changes
    var dk = {}; (ev.keys || []).forEach(function (k) { dk[k] = true; dk[String(k).replace(/^2F\|/, 'TOP|')] = true; });
    deleteWhere_('Counts', function (r) { return dk[r[0] + '|' + r[1]]; });
  } else if (ev.type === 'COUNTDONE') {
    var keys = {}; (ev.keys || []).forEach(function (k) { keys[k] = true; keys[String(k).replace(/^2F\|/, 'TOP|')] = true; });
    rows_('Counts').forEach(function (r) { if (keys[r[0] + '|' + r[1]]) setIn_(String(r[0]), String(r[1]), r[2], Number(r[3]) || 0, t, ev.who, ev.id, String(r[0]) === 'TOP' ? parts_(r[7]) : null); });
    deleteWhere_('Counts', function (r) { return keys[r[0] + '|' + r[1]]; });
  }
  // DAMAGED is only logged: damaged returns do not go back to stock.
}

function stock_(id, name, qty, mode, why, t) {
  var sh = sheet_('Stock'), s = findRow_('Stock', id);
  if (s) {
    var now = mode === 'set' ? qty : (Number(s.values[2]) || 0) + qty;
    sh.getRange(s.row, 3, 1, 3).setValues([[now, why, t]]);
  } else {
    sh.appendRow([id, name || '', mode === 'set' ? qty : qty, why, t]);
  }
}

function box_(loc, state, net, wo, made, t, who) {
  if (!loc) return;
  var sh = sheet_('Boxes'), b = findRow_('Boxes', loc);
  var row = [loc, state, net || '', wo || '', made ? new Date(made) : '', t, workerName_(who)];
  if (b) sh.getRange(b.row, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
}

// Undo: put back exactly what the undone scan changed. The app sends the old values.
function undo_(ev, t) {
  var o = ev.undoes ? findRow_('Scans', ev.undoes) : null;
  if (o && String(o.values[11]).indexOf(' · UNDONE') < 0) sheet_('Scans').getRange(o.row, 12).setValue(String(o.values[11] || '') + ' · UNDONE');
  var st = ev.stock || {};
  Object.keys(st).forEach(function (id) { if (Number(st[id])) stock_(id, id === ev.net ? ev.netName : '', Number(st[id]), 'add', 'Undo', t); });
  var bt = ev.batch;
  if (bt && bt.wo) {
    var b = findRow_('Batches', bt.wo);
    if (b) {
      var sh = sheet_('Batches'), s0 = Number(bt.stage);
      sh.getRange(b.row, 5, 1, 3).setValues([[Number(bt.good), STAGES[s0], s0]]);
      sh.getRange(b.row, 10).setValue(bt.loc || '');
      for (var s = s0 + 1; s <= 6; s++) sh.getRange(b.row, 9 + s * 2, 1, 2).setValues([['', '']]);
      if (Number(bt.rej)) sh.getRange(b.row, 23).setValue(Math.max(0, (Number(b.values[22]) || 0) - Number(bt.rej)));
    }
  }
  var bx = ev.boxes || {};
  Object.keys(bx).forEach(function (c) {
    var r = bx[c];
    if (r) box_(c, r.state || 'full', r.net, r.wo, r.made, t, ev.who);
    else deleteWhere_('Boxes', function (row) { return String(row[0]) === c; });
  });
  var cs = ev.counts || {};
  Object.keys(cs).forEach(function (k) {
    var r = cs[k], p = k.split('|');
    if (r) count_(p[0], p[1], '', r.qty, t, ev.who, ev.id);
    else deleteWhere_('Counts', function (row) { return String(row[0]) === p[0] && String(row[1]) === p[1]; });
  });
  var ca = ev.countsAdd || {}; // undo of a version 6 put away: take the nets back off, so adds from other phones are kept
  Object.keys(ca).forEach(function (k) { var p = k.split('|'); countAdd_(p[0], p[1], '', Number(ca[k].add) || 0, !!ca[k].drop, t, ev.who, ev.id); });
  var pa = ev.putAdd || {}; // undo of a put away (version 7): the stock part comes back through ev.stock
  Object.keys(pa).forEach(function (k) { var p = k.split('|'); countAdd_(p[0], p[1], '', Number(pa[k].add) || 0, !!pa[k].drop, t, ev.who, ev.id, 'In boxes'); });
  var tp = ev.topParts || {}; // undo on top of the racks (version 10): part boxes come back or go again
  Object.keys(tp).forEach(function (id) { topParts_(id, tp[id].add, tp[id].del); });
  var pk = ev.picks || {}; // undo of a pick from a pick list (version 9): the line is not ticked any more
  Object.keys(pk).forEach(function (k) { var p = k.split('|'); pickLine_(p[0], p[1], Number(pk[k]) || 0, 0, t); });
}

// Put away: add nets to a box (or TOP) count. Several phones can add to the same box at once.
// drop = the row did not exist before this add, so remove it again when it goes back to 0.
function countAdd_(box, net, name, add, drop, t, who, id, tab) {
  if (!box || !net) return;
  tab = tab || 'Counts';
  var sh = sheet_(tab), r = rows_(tab);
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(box) && String(r[i][1]) === String(net)) {
    var q = (Number(r[i][3]) || 0) + add;
    if (drop && q <= 0) { sh.deleteRow(i + 2); return; }
    sh.getRange(i + 2, 1, 1, 7).setValues([[box, net, name || r[i][2], Math.max(0, q), t, workerName_(who), id || '']]); return;
  }
  if (add > 0) sh.appendRow([box, net, name || '', add, t, workerName_(who), id || '']);
}

// Box count: one row per box + net (a 3-bin box has one row per color). A new count of the same box replaces the old one.
function count_(box, net, name, qty, t, who, id, parts) {
  if (!box || !net) return;
  var sh = sheet_('Counts'), r = rows_('Counts'), row = [box, net, name || '', Number(qty) || 0, t, workerName_(who), id || '', box === 'TOP' && parts ? partsText_(fit_(parts_(parts), Number(qty) || 0)) : ''];
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(box) && String(r[i][1]) === String(net)) {
    if (!name) row[2] = r[i][2];
    sh.getRange(i + 2, 1, 1, row.length).setValues([row]); return;
  }
  sh.appendRow(row);
}

function deleteWhere_(name, test) {
  var sh = sheet_(name), r = rows_(name);
  for (var i = r.length - 1; i >= 0; i--) if (test(r[i])) sh.deleteRow(i + 2);
}

// Reset inventory to zero (Owner only). First a snapshot of every row that is cleared goes to the Snapshots tab,
// then Stock, Boxes, Counts and In boxes are emptied. The scan log (Scans) and Batches stay: history is never lost.
function reset_(ev, t) {
  var id = 'SNAP-' + stamp_(t), n = snapshot_(id, t, workerName_(ev.who));
  clearTabs_();
  PropertiesService.getScriptProperties().setProperty('RESET_AT', t.toISOString());
  var row = findRow_('Scans', ev.id);
  if (row) sheet_('Scans').getRange(row.row, 12).setValue('Inventory reset to zero · snapshot ' + id + ' (' + n + ' rows)' + (ev.reason ? ' · reason: ' + ev.reason : ''));
}

// ---------- number per box ----------
function inBox_(box, net) { var r = rows_('In boxes'); for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(box) && String(r[i][1]) === String(net)) return { row: i + 2, qty: Number(r[i][3]) || 0, values: r[i] }; return null; }
// parts: the part boxes on top (TOP only). null = keep the ones there, fitted to the new number.
function setIn_(box, net, name, qty, t, who, id, parts) {
  var sh = sheet_('In boxes'), f = inBox_(box, net), row = [box, net, name || (f ? f.values[2] : ''), qty, t, workerName_(who), id || ''];
  if (box === 'TOP') row.push(partsText_(fit_(parts ? parts_(parts) : (f ? parts_(f.values[7]) : []), qty)));
  if (f) sh.getRange(f.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
}
// ---------- top of the racks: full boxes of 25 and part boxes (version 10) ----------
// The TOP row keeps the number of nets on top (part of the total, as before) and the part boxes, e.g. "22,14".
// Full boxes = (nets on top - part boxes) / 25. A number left over (an old count that is not a multiple of 25) shows as one more part box.
function isTop_(loc) { return loc === 'TOP' || loc === '2F'; }
function parts_(v) { return (Array.isArray(v) ? v : String(v == null ? '' : v).split(/[^0-9]+/)).map(function (x) { return Math.round(Number(x) || 0); }).filter(function (x) { return x > 0; }); }
function partsText_(p) { return p.join(','); }
function fit_(p, q) { p = p.slice(); var s = p.reduce(function (a, x) { return a + x; }, 0); while (s > q && p.length) s -= p.pop(); return p; } // never more in part boxes than on top
// add / take away part boxes on top for one net, then fit them to the number on top
function topParts_(net, add, del) {
  var f = inBox_('TOP', net); if (!f) return;
  var p = parts_(f.values[7]);
  parts_(del || []).forEach(function (x) { var i = p.indexOf(x); if (i >= 0) p.splice(i, 1); });
  p = p.concat(parts_(add || []));
  var txt = partsText_(fit_(p, f.qty));
  if (txt !== String(f.values[7] || '')) sheet_('In boxes').getRange(f.row, 8).setValue(txt);
}
// a pick from a box takes the nets off that box's number (never below 0; the total per net is what counts)
function takeOff_(box, net, q, t, who, id) {
  var f = inBox_(box === '2F' ? 'TOP' : box, net); if (!f) return;
  sheet_('In boxes').getRange(f.row, 4, 1, 4).setValues([[Math.max(0, f.qty - q), t, workerName_(who), id || '']]);
  if (isTop_(box)) topParts_(net);
}
function topText_(q, p) { // 72 with part box 22 -> "2 full + part 22 = 72"
  p = fit_(p, q); var rest = q - p.reduce(function (a, x) { return a + x; }, 0), full = Math.floor(rest / TOP_BOX), left = rest - full * TOP_BOX;
  if (left) p = p.concat([left]);
  return (full ? full + ' full' : '') + (p.length ? (full ? ' + ' : '') + 'part ' + p.join(', ') : '') + (full || p.length ? ' = ' + q : '0');
}
function boxQty_(ev, t) {
  if (!ev.loc || !ev.net) return;
  var loc = ev.loc === '2F' ? 'TOP' : ev.loc, f = inBox_(loc, ev.net), was = f ? f.qty : 0, q = Math.max(0, Math.round(Number(ev.qty) || 0));
  var was0 = loc === 'TOP' && f ? topText_(was, parts_(f.values[7])) : String(was);
  setIn_(loc, ev.net, ev.netName, q, t, ev.who, ev.id, loc === 'TOP' && Array.isArray(ev.parts) ? ev.parts : null);
  if (q !== was) stock_(ev.net, ev.netName, q - was, 'add', (ev.upload ? 'Excel upload ' : 'Box change ') + loc, t);
  var row = findRow_('Scans', ev.id), now = loc === 'TOP' ? topText_(q, parts_(inBox_('TOP', ev.net).values[7])) : String(q);
  if (row) sheet_('Scans').getRange(row.row, 12).setValue((ev.upload ? 'Excel upload ' + ev.upload + ': ' : 'Box change: ') + loc + ' ' + was0 + ' → ' + now + (ev.reason ? ' · reason: ' + ev.reason : ''));
  if (loc !== 'TOP' && ev.boxState) { var b = findRow_('Boxes', loc), cur = b ? b.values[1] : 'full'; if (cur !== ev.boxState) box_(loc, ev.boxState, ev.boxNet || '', '', '', t, ev.who); }
}

// ---------- pick lists (version 9) ----------
// One row per list + net. Qty = nets taken off stock for it, Picked = nets the pickers ticked off. State open / done.
function pickList_(ev, t) {
  if (!ev.list || rows_('Pick lists').some(function (r) { return String(r[0]) === String(ev.list); })) return; // a list comes off stock only once
  var sh = sheet_('Pick lists'), out = [], n = 0, keep = !!ev.keep, boxes = !keep && !!ev.boxes, no = pickNo_(t);
  (ev.lines || []).forEach(function (l) {
    var q = Math.max(0, Math.round(Number(l.qty) || 0)); if (!l.net || !q) return;
    if (!keep) stock_(l.net, l.netName, -q, 'add', 'Pick list #' + no + ' ' + ev.list, t);
    var from = boxes ? from_(l.from) : [];
    from.forEach(function (f) { takeOff_(f[0], l.net, f[1], t, ev.who, ev.id); });
    out.push([ev.list, l.net, l.netName || '', q, 0, t, workerName_(ev.who), 'open', new Date(), no, keep ? 'kept' : boxes ? 'boxes' : 'off', String(l.note || ''), '', '', fromText_(from)]); n += q;
  });
  if (out.length) sh.getRange(sh.getLastRow() + 1, 1, out.length, TABS['Pick lists'].length).setValues(out);
  var row = findRow_('Scans', ev.id);
  if (row) sheet_('Scans').getRange(row.row, 12).setValue('Pick list #' + no + ' (' + ev.list + ') final: ' + n + ' nets' + (keep ? ', stock not changed' : ' off stock') + ' (' + out.length + ' lines)');
}
// which boxes the nets of a list came off: [[box, qty], ...] from the app, or "AR-C3-R5:1,TOP:2" from the sheet
function from_(v) {
  var a = Array.isArray(v) ? v : String(v == null ? '' : v).split(',').filter(Boolean).map(function (x) { var i = x.lastIndexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; });
  return a.map(function (f) { return [String(f[0]) === '2F' ? 'TOP' : String(f[0]), Math.max(0, Math.round(Number(f[1]) || 0))]; }).filter(function (f) { return f[0] && f[1] > 0; });
}
function fromText_(a) { return a.map(function (f) { return f[0] + ':' + f[1]; }).join(','); }
// the next number for a list made that day: one more than the highest number of that day's lists (undone lists do not count)
function pickNo_(t) {
  var tz = Session.getScriptTimeZone(), day = Utilities.formatDate(t, tz, 'yyyyMMdd'), lists = {}, max = 0;
  rows_('Pick lists').forEach(function (r) {
    if (!r[0] || String(r[7]) === 'undone' || !r[5] || typeof r[5].getTime !== 'function' || Utilities.formatDate(r[5], tz, 'yyyyMMdd') !== day) return;
    lists[r[0]] = 1; max = Math.max(max, Number(r[9]) || 0);
  });
  return Math.max(max, Object.keys(lists).length) + 1;
}
// undo Final (manager): only while nothing of the list is picked. Nets go back to stock unless the list kept stock.
function pickUndo_(ev, t) {
  var sh = sheet_('Pick lists'), r = rows_('Pick lists'), mine = [], row = findRow_('Scans', ev.id), say = function (x) { if (row) sheet_('Scans').getRange(row.row, 12).setValue(x); };
  r.forEach(function (x, i) { if (String(x[0]) === String(ev.list)) mine.push({ x: x, j: i }); });
  if (!mine.length || mine.some(function (o) { return String(o.x[7]) === 'undone'; })) { say('Undo of pick list ' + ev.list + ' refused: no such list'); return; }
  if (mine.some(function (o) { return (Number(o.x[4]) || 0) > 0; })) { say('Undo of pick list ' + ev.list + ' refused: nets were already picked'); return; }
  var n = 0, no = Number(mine[0].x[9]) || '';
  mine.forEach(function (o) {
    var q = Number(o.x[3]) || 0;
    if (String(o.x[10]) !== 'kept' && q) { stock_(String(o.x[1]), o.x[2], q, 'add', 'Undo pick list #' + no + ' ' + ev.list, t); n += q; }
    if (String(o.x[10]) === 'boxes') from_(o.x[14]).forEach(function (f) { countAdd_(f[0], String(o.x[1]), o.x[2], f[1], false, t, ev.who, ev.id, 'In boxes'); }); // back into the boxes it came from
    sh.getRange(o.j + 2, 8, 1, 2).setValues([['undone', new Date()]]);
  });
  say('Pick list #' + no + ' (' + ev.list + '): Final undone' + (n ? ', ' + n + ' nets back to stock' : ', stock not changed'));
}
// picking done (any signed-in worker): who and when, on every line of the list. Stock, boxes and the list numbers stay as they are.
function pickDone_(ev, t) {
  var sh = sheet_('Pick lists'), who = workerName_(ev.who), r = rows_('Pick lists'), from = {};
  (ev.lines || []).forEach(function (l) { from[String(l.net)] = l.from || []; });
  r.forEach(function (x, i) {
    if (String(x[0]) !== String(ev.list) || String(x[7]) === 'undone') return;
    sh.getRange(i + 2, 13, 1, 2).setValues([[who, t]]);
    if (!ev.all) return;
    var q = Number(x[3]) || 0, left = Math.max(0, q - (Number(x[4]) || 0)), net = String(x[1]);
    if (left && String(x[10]) === 'kept') { // "don't remove" list: the nets come off stock and their boxes now
      stock_(net, x[2], -left, 'add', 'Pick list #' + (x[9] || '') + ' ' + ev.list + ' picked', t);
      from_(from[net]).forEach(function (f) { takeOff_(f[0], net, f[1], t, ev.who, ev.id); });
    }
    sh.getRange(i + 2, 5).setValue(q); sh.getRange(i + 2, 8, 1, 2).setValues([['done', new Date()]]);
  });
}
// delete a pick list (manager), at any time: what was not picked goes back to stock (unless the list kept stock) and back into the
// boxes it came off at Final; nets already picked stay off. The list is marked "undone" so it shows nowhere.
function pickDel_(ev, t) {
  var sh = sheet_('Pick lists'), r = rows_('Pick lists'), n = 0, no = '', row = findRow_('Scans', ev.id);
  r.forEach(function (x, i) {
    if (String(x[0]) !== String(ev.list) || String(x[7]) === 'undone') return;
    no = x[9] || no;
    var left = Math.max(0, (Number(x[3]) || 0) - (Number(x[4]) || 0)), net = String(x[1]), mode = String(x[10]);
    if (left && mode !== 'kept') { stock_(net, x[2], left, 'add', 'Pick list deleted ' + ev.list, t); n += left; }
    if (left && mode === 'boxes') { var rest = left; from_(x[14]).forEach(function (f) { var k = Math.min(rest, f[1]); if (k > 0) { countAdd_(f[0], net, x[2], k, false, t, ev.who, ev.id, 'In boxes'); rest -= k; } }); }
    sh.getRange(i + 2, 8, 1, 2).setValues([['undone', new Date()]]);
  });
  if (row) sheet_('Scans').getRange(row.row, 12).setValue('Pick list #' + no + ' (' + ev.list + ') deleted' + (n ? ', ' + n + ' nets back to stock' : ', stock not changed') + (ev.reason ? ' · reason: ' + ev.reason : ''));
}
function pickLine_(list, net, dPicked, dQty, t) {
  var sh = sheet_('Pick lists'), r = rows_('Pick lists'), hit = false;
  for (var i = 0; i < r.length; i++) if (String(r[i][0]) === String(list) && String(r[i][1]) === String(net)) {
    var q = Math.max(0, (Number(r[i][3]) || 0) + dQty), p = Math.max(0, (Number(r[i][4]) || 0) + dPicked);
    sh.getRange(i + 2, 4, 1, 2).setValues([[q, p]]); sh.getRange(i + 2, 9).setValue(new Date()); r[i][3] = q; r[i][4] = p; hit = true; break;
  }
  if (!hit) return;
  var mine = r.map(function (x, j) { return { x: x, j: j }; }).filter(function (o) { return String(o.x[0]) === String(list); });
  var done = mine.every(function (o) { return (Number(o.x[4]) || 0) >= (Number(o.x[3]) || 0); });
  mine.forEach(function (o) { sh.getRange(o.j + 2, 8).setValue(done ? 'done' : 'open'); });
}

function snapshot_(id, t, who) {
  var snap = sheet_('Snapshots'), out = [];
  SNAP_TABS.forEach(function (name) {
    rows_(name).forEach(function (r) { if (r[0] !== '') out.push([id, t, who, name, JSON.stringify(r)]); });
  });
  if (!out.length) out.push([id, t, who, '(nothing)', '']);
  snap.getRange(snap.getLastRow() + 1, 1, out.length, 5).setValues(out);
  return out.length;
}
function clearTabs_() {
  SNAP_TABS.forEach(function (name) { var sh = sheet_(name); if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, TABS[name].length).clearContent(); });
}
function stamp_(t) { return Utilities.formatDate(t, Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss'); }

// Restore (Admin): copy of the current inventory first, then Stock, Boxes, Counts and In boxes come back from the snapshot.
function restore_(ev, t) {
  var src = snapRows_(String(ev.snap || '')), n = SNAP_TABS.reduce(function (a, k) { return a + src[k].length; }, 0);
  var row = findRow_('Scans', ev.id);
  if (!ev.snap || !rows_('Snapshots').some(function (r) { return String(r[0]) === String(ev.snap); })) { if (row) sheet_('Scans').getRange(row.row, 12).setValue('Restore refused: no snapshot ' + ev.snap); return; }
  var id = 'SNAP-' + stamp_(t) + '-before-restore';
  snapshot_(id, t, workerName_(ev.who));
  clearTabs_();
  SNAP_TABS.forEach(function (name) {
    var rs = src[name].map(function (r) { var o = r.slice(0, TABS[name].length); while (o.length < TABS[name].length) o.push(''); return o; });
    if (rs.length) { var sh = sheet_(name); sh.getRange(2, 1, rs.length, TABS[name].length).setValues(rs); }
  });
  PropertiesService.getScriptProperties().setProperty('RESET_AT', t.toISOString());
  if (row) sheet_('Scans').getRange(row.row, 12).setValue('Inventory restored from ' + ev.snap + ' (' + n + ' rows) · copy of before: ' + id + (ev.reason ? ' · reason: ' + ev.reason : ''));
}

// ---------- work orders: door nets (version 12) ----------
// One work order = one or many sizes and colours (lines), 1 to 1000 nets in all. Every net has its own label: WOMQD045-07/20 =
// door order 45, net 7 of 20 (counted over the whole order; each label shows its own size and colour).
// A reprinted label gets "-R2", "-R3" ...; the older label then stops working. Each net goes through the steps below. At Cutting to
// Packing a worker scans Received, then Done. Rack-in: scan the net, then the box; the net is added to stock like IN.
// Every scan is a row in Production (never deleted) and adds up in Production daily (per person, per step, per day).
var WO_STEPS = ['Cutting', 'Stitch base', 'Stitch sides', 'Final finishing', 'Packing', 'Rack-in'];
var WO_RACK = 5;          // step number of Rack-in; a racked net has step 6
var WO_MAX = 1000;        // nets in one order
var WO_PURPOSE = ['Rack', 'Top', 'FBA', 'Bulk', 'Hold']; // where the order's nets go after Packing. FBA, Bulk, Hold: never in stock
var WO_APART = { FBA: 1, Bulk: 1, Hold: 1, Custom: 1 }; // Custom: a customer's custom size order, ready to ship (version 17)
var WO_KEEP_DAYS = 14;    // a finished order's net rows move to "WO nets done" after this many days (Production keeps everything)
var WO_ = null;           // this request's copy of the work order tabs, written back once at the end (fast for 1000 nets)
var WO_N = TABS['WO nets'].length, WO_O = TABS['Work orders'].length, WO_P = TABS.Production.length, WO_D = TABS['Production daily'].length;

function pad_(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
function woCode_(no, win) { return (win ? 'WOMQW' : 'WOMQD') + pad_(no, 3); } // WOMQW: window and exhaust nets (version 27)
var DOOR_NET_RE_ = /^DN-\d{3}x\d{2,3}-(BK|BR|GR)$/, WIN_NET_RE_ = /^WN-\d+(\.\d+)?x\d+(\.\d+)?(FT)?-(BK|GR|CR|WH|YW)$/;
function isWinNet_(id) { return WIN_NET_RE_.test(String(id || '')); }
function stockNet_(id) { id = String(id || ''); return DOOR_NET_RE_.test(id) || WIN_NET_RE_.test(id); } // a net the racks keep: door or window/exhaust
function woNetCode_(order, k, qty) { return order + '-' + pad_(k, Math.max(2, String(qty).length)) + '/' + qty; }
function woParse_(code) { // "WOMQD045-07/20-R2" -> { base: "WOMQD045-07/20", order: "WOMQD045", label: 2 }
  if (/^\d{6,}$/.test(String(code || '').trim())) return cusParse_(String(code).trim()); // a custom net: order number + net number (version 17)
  var m = /^(WOMQ[DW]\d{3,})-(\d+)\/(\d+)(?:-R(\d+))?$/.exec(String(code || '').trim().toUpperCase());
  return m ? { base: m[1] + '-' + m[2] + '/' + m[3], order: m[1], label: m[4] ? Number(m[4]) : 1 } : null;
}
function day_(t) { return Utilities.formatDate(t, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function dk_(v) { return v && typeof v.getTime === 'function' ? day_(v) : String(v == null ? '' : v).replace(/^'/, '').slice(0, 10); } // the Day column, written as text
function ensureRows_(sh, last) { if (sh.getMaxRows && sh.getMaxRows() < last) sh.insertRowsAfter(sh.getMaxRows(), last - sh.getMaxRows()); }
function woLoad_() {
  if (WO_) return WO_;
  var r = rows_('WO nets'), o = rows_('Work orders'), idx = {}, byOrder = {}, oidx = {};
  var dirty = woZeros_(r, o);
  r.forEach(function (x, i) { if (!x[0]) return; idx[x[0]] = i; (byOrder[x[1]] = byOrder[x[1]] || []).push(i); });
  o.forEach(function (x, i) { if (x[0]) oidx[x[0]] = i; });
  WO_ = { r: r, n0: r.length, idx: idx, byOrder: byOrder, dirty: dirty, o: o, o0: o.length, oidx: oidx, odirty: {}, prod: [], daily: null, ddirty: {}, undone: [], oupd: {} };
  return WO_;
}
// a custom net whose order number starts with 0 (S00033, INV ...: the app gives 000002) was saved before version 22 as a number (2001):
// give it its zeros back (000002001, the barcode on its label); the row is written again as text
function woZeros_(r, o) {
  var keys = {}, dirty = {};
  o.forEach(function (x) { if (String(x[13]) !== 'Custom' || !x[20]) return; var c; try { c = JSON.parse(x[20]); } catch (e) { return; }
    (c.subs || [c]).forEach(function (sb) { if (/^0/.test(String(sb.key || ''))) (keys[x[0]] = keys[x[0]] || []).push(String(sb.key)); }); });
  r.forEach(function (x, i) {
    var s = String(x[0]), ks = keys[x[1]]; if (!ks || !/^\d+$/.test(s)) return;
    ks.forEach(function (k) { var full = k + pad_(Number(s.slice(-3)), 3); if (full !== s && full.length === k.length + 3 && Number(full) === Number(s)) { x[0] = full; dirty[i] = 1; } });
  });
  return dirty;
}
function writeRows_(name, rows, dirty, width) { // write the changed rows back, joined into blocks of rows next to each other
  var sh = sheet_(name), ks = Object.keys(dirty).map(Number).sort(function (a, b) { return a - b; });
  if (!ks.length) return;
  ensureRows_(sh, ks[ks.length - 1] + 2);
  for (var i = 0; i < ks.length;) {
    var j = i; while (j + 1 < ks.length && ks[j + 1] === ks[j] + 1) j++;
    txt_(sh, name, ks[i] + 2, j - i + 1);
    sh.getRange(ks[i] + 2, 1, j - i + 1, width).setValues(rows.slice(ks[i], ks[j] + 1));
    i = j + 1;
  }
}
function woFlush_() {
  var W = WO_; if (!W) return;
  Object.keys(W.oupd).forEach(function (o) { woOrderCount_(o, W.oupd[o]); });
  writeRows_('WO nets', W.r, W.dirty, WO_N);
  writeRows_('Work orders', W.o, W.odirty, WO_O);
  if (W.daily) writeRows_('Production daily', W.daily.rows, W.ddirty, WO_D);
  var P = sheet_('Production');
  if (W.undone.length) { var ur = P.getLastRow(); W.undone.forEach(function (u) { if (u.row <= ur) P.getRange(u.row, WO_P).setValue(u.t); }); }
  if (W.prod.length) { var last = P.getLastRow(); ensureRows_(P, last + 1 + W.prod.length); txt_(P, 'Production', last + 1, W.prod.length); P.getRange(last + 1, 1, W.prod.length, WO_P).setValues(W.prod); }
  WO_ = null;
  if (W.cus && W.cus.length) cusWrite_(W.cus);
}
function woSeen_(seen, mine) { // ids of the last work order scans (an event saved twice is applied once), and who entered them
  var P = sheet_('Production'), n = P.getLastRow(); if (n < 2) return;
  var k = Math.min(n - 1, 5000), v = P.getRange(n - k + 1, 1, k, 14).getValues();
  v.forEach(function (r) { var id = String(r[0]).split('#')[0]; if (id) { seen[id] = true; mine[id] = String(r[13]); } });
}
// label printing rights (version 28, owner 19 Dec 2026): a manager gives them to anyone for today, 7 days, 1 month or 6 months, and takes them back
//   any time. LABEL_RIGHTS = { until: { 'EMP-06': '2027-01-18' } } (last day it works); the old { day, ids } form (today only) still reads.
function labelUntil_() {
  try {
    var x = JSON.parse(PropertiesService.getScriptProperties().getProperty('LABEL_RIGHTS') || '{}'), u = {}, t = day_(new Date()), out = {};
    if (x.until) u = x.until; else if (x.day && x.ids) x.ids.forEach(function (id) { u[id] = x.day; });
    Object.keys(u).forEach(function (id) { if (String(u[id]) >= t) out[id] = String(u[id]); });
    return out;
  } catch (e) { return {}; }
}
function rights_() { return Object.keys(labelUntil_()); }
function canLabels_(me) { return atLeast_(me.level, 'Manager') || rights_().indexOf(me.id) >= 0; }
// Fix rights (version 25): a manager lets someone resolve custom order changes (the Fix pop-up). Kept until a manager takes them away.
function fixRights_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('FIX_RIGHTS') || '[]'); } catch (e) { return []; } }
function canFix_(me) { return atLeast_(me.level, 'Manager') || fixRights_().indexOf(me.id) >= 0; }
function fixRightsSet_(id, on) { var ids = fixRights_().filter(function (x) { return x !== id; }); if (on) ids.push(id); PropertiesService.getScriptProperties().setProperty('FIX_RIGHTS', JSON.stringify(ids)); }
function rightsSet_(id, on, days) { // days: 1 = today only (old phones send none), 7, 30, 182; gives back the last day
  var u = labelUntil_(); delete u[id];
  if (on) { var d = new Date(); d.setDate(d.getDate() + Math.max(1, Math.min(366, Math.round(Number(days) || 1))) - 1); u[id] = day_(d); }
  PropertiesService.getScriptProperties().setProperty('LABEL_RIGHTS', JSON.stringify({ until: u }));
  return u[id] || '';
}
// net row: 0 Code, 1 Order, 2 No, 3 Net ID, 4 Step, 5 Status (wait / recv / rejected / racked / ready / shipped / closed = completed by hand), 6 Last by, 7 Last at,
//   8 Box, 9 Label, 10 Received at, 11 Reworks, 12-16 who did Cutting ... Packing, 17 Note (why rejected or sent back),
//   18 Dest (Rack, Top, FBA, Bulk, Hold: where it went after Packing), 19 Ref (FBA shipment ID or buyer)
function woState_(r) { return [Number(r[4]) || 0, String(r[5] || 'wait')]; }
function woSay_(r) { // where the net is, in plain words
  var s = Number(r[4]) || 0, st = String(r[5] || 'wait'), who = r[6] ? workerName_(r[6]) : '';
  if (st === 'racked') return 'already on the rack' + (r[8] ? ' in ' + r[8] : '');
  if (st === 'ready') return 'ready for ' + woDestWord_(r[18], r[19]) + ', not in stock';
  if (st === 'shipped') return 'already shipped (' + woDestWord_(r[18], r[19]) + ')';
  if (st === 'rejected') return 'rejected' + (r[17] ? ' (' + r[17] + ')' : '');
  if (st === 'closed') return 'completed by hand (order marked complete)';
  if (st === 'recv') return 'already received at ' + stepName_(r[3], s) + (who ? ' by ' + who : '');
  return 'waiting for ' + (s === WO_RACK ? 'Rack-in' : stepName_(r[3], s)) + (who && s ? ' (last step by ' + who + ')' : '');
}
function woDestWord_(d, ref) { d = String(d || ''); ref = String(ref || ''); return (d === 'Custom' ? 'shipping, order' : d === 'FBA' ? 'FBA' : d === 'Bulk' ? 'bulk buyer' : d === 'Hold' ? 'hold' : d === 'Top' ? 'top of the racks' : 'the rack') + (ref ? ' ' + ref : ''); }
function woPurpose_(o) { var p = String(o[13] || ''); return p === 'Custom' || WO_PURPOSE.indexOf(p) >= 0 ? p : 'Rack'; } // old orders: the rack
function prodRow_(ev, t, who, r, step, action, extra) {
  var x = extra || {};
  return [x.id || ev.id, t, who, workerName_(who), r[1], r[0], r[3], step == null ? '' : (WO_STEPS[step] || 'On rack'), action, x.min == null ? '' : x.min, x.box || '', ev.reason || '',
    x.caused || '', ev.who || '', x.station || '', x.before ? JSON.stringify(x.before) : '', x.after ? JSON.stringify(x.after) : '', ''];
}
function dailyLoad_() {
  var W = woLoad_(); if (W.daily) return W.daily;
  var rows = rows_('Production daily'), idx = {};
  rows.forEach(function (r, i) { if (r[0]) idx[dk_(r[0]) + '|' + r[1] + '|' + r[3]] = i; });
  W.daily = { rows: rows, idx: idx }; return W.daily;
}
// add to the numbers of one person at one step on one day. f: 4 Received, 5 Done, 8 Rejects caused, 9 Rework caused
function daily_(t, who, step, f, d, min) {
  if (!who || step == null || step < 0) return;
  var D = dailyLoad_(), day = day_(t), name = WO_STEPS[step] || 'On rack', k = day + '|' + who + '|' + name, i = D.idx[k];
  if (i == null) { if (d < 0) return; i = D.rows.length; D.idx[k] = i; D.rows.push(["'" + day, who, workerName_(who), name, 0, 0, 0, 0, 0, 0, '', '']); }
  var r = D.rows[i];
  r[f] = Math.max(0, (Number(r[f]) || 0) + d);
  if (min != null && min !== '') { r[6] = Math.max(0, Math.round(((Number(r[6]) || 0) + d * Number(min)) * 10) / 10); r[7] = Math.max(0, (Number(r[7]) || 0) + d); }
  if (d > 0 && f < 8) { if (!r[10] || new Date(r[10]) > t) r[10] = t; if (!r[11] || new Date(r[11]) < t) r[11] = t; }
  WO_.ddirty[i] = 1;
}
function prodDaily_(test) {
  return rows_('Production daily').filter(function (r) { return r[0] && test(dk_(r[0])); }).map(function (r) {
    return { day: dk_(r[0]), who: String(r[1]), name: String(r[2]), step: String(r[3]), recv: Number(r[4]) || 0, done: Number(r[5]) || 0, min: Number(r[6]) || 0, timed: Number(r[7]) || 0, rej: Number(r[8]) || 0, rework: Number(r[9]) || 0, first: iso_(r[10]), last: iso_(r[11]) };
  });
}
function woSet_(i, row) { WO_.r[i] = row; WO_.dirty[i] = 1; }
function woOrderUpdate_(order, t) { woLoad_().oupd[order] = t; } // counted once, when the changes are written
function woOrderCount_(order, t) { // racked / rejected / ready / shipped counts; the order is done when no net is left in production
  var W = WO_, oi = W.oidx[order]; if (oi == null) return;
  var o = W.o[oi], racked = 0, rej = 0, ready = 0, ship = 0, closed = 0, all = (W.byOrder[order] || []).length;
  (W.byOrder[order] || []).forEach(function (i) { var st = String(W.r[i][5]); if (st === 'racked') racked++; else if (st === 'rejected') rej++; else if (st === 'ready') ready++; else if (st === 'shipped') ship++; else if (st === 'closed') closed++; });
  var done = all > 0 && racked + rej + ready + ship + closed === all;
  o[9] = racked; o[10] = rej; o[16] = ready; o[17] = ship;
  if (done && o[7] !== 'done') { o[7] = 'done'; o[8] = t; } else if (!done && o[7] === 'done') { o[7] = 'open'; o[8] = ''; }
  W.odirty[oi] = 1;
  cusTrack_(o, t);
}
// one step for one net. Returns null when saved, otherwise why not.
function woOne_(ev, t, i, who, act, extra) {
  var W = woLoad_(), dl = woTrialO_(W.o[W.oidx[W.r[i][1]]] || []) ? function () {} : daily_, r = W.r[i].slice(), before = W.r[i].slice(4), s = Number(r[4]) || 0, st = String(r[5] || 'wait'), x = extra || {}, min = null, caused = '', step = s, action, box = '';
  if (act === 'RECV') {
    if (st !== 'wait' || s >= WO_RACK) return r[0] + ' is ' + woSay_(r) + '.';
    r[5] = 'recv'; r[10] = t; action = 'Received';
  } else if (act === 'DONE') {
    if (st !== 'recv' || s >= WO_RACK) return r[0] + ' is ' + woSay_(r) + '.';
    if (r[10]) min = Math.round((t.getTime() - new Date(r[10]).getTime()) / 6000) / 10;
    if (min != null && (min < 0 || min > 24 * 60)) min = null; // a time over a day is not a working time: not counted in the average
    r[12 + s] = who; r[4] = cusNext_(r[3], s); r[5] = 'wait'; r[10] = ''; action = 'Done';
  } else if (act === 'RACKIN') { // packed net into its box (or a ready net moved to the racks by a manager): stock goes up
    var moved = st === 'ready';
    if (cusNet_(r[3])) return r[0] + ' is a custom size net for a customer: it never goes into stock.';
    if (moved && !x.mgr) return r[0] + ' is ' + woSay_(r) + '. Only a manager can move it to the racks.';
    if (!moved && (st !== 'wait' || s !== WO_RACK)) return r[0] + ' is ' + woSay_(r) + '.';
    box = String(ev.loc || '').toUpperCase(); if (box === '2F') box = 'TOP';
    if (!box) return 'Scan the box the net goes into.';
    r[4] = 6; r[5] = 'racked'; r[8] = box; r[18] = box === 'TOP' ? 'Top' : 'Rack'; action = moved ? 'Move to rack' : 'Rack-in';
  } else if (act === 'READY') { // packed, kept apart for FBA, a bulk buyer or on hold: not stock
    var dst = String(ev.dest || ''), restage = st === 'ready';
    if (!WO_APART[dst]) return 'Pick where the net goes.';
    if ((dst === 'Custom') !== !!cusNet_(r[3])) return cusNet_(r[3]) ? r[0] + ' is a custom size net: it is ready to ship to its customer only.' : 'Only custom size nets go to a customer order.';
    if (restage && !x.mgr) return r[0] + ' is ' + woSay_(r) + '.';
    if (!restage && (st !== 'wait' || s !== WO_RACK)) return r[0] + ' is ' + woSay_(r) + '.';
    var oo = W.o[W.oidx[r[1]]] || [];
    r[4] = 6; r[5] = 'ready'; r[18] = dst; r[19] = String(cusNet_(r[3]) ? r[19] || oo[14] || '' : ev.ref != null ? ev.ref : (woPurpose_(oo) === dst ? oo[14] || '' : '')).slice(0, 60);
    action = restage ? 'Ready: changed' : 'Ready';
  } else if (act === 'SHIP') {
    if (st !== 'ready') return r[0] + ' is ' + woSay_(r) + '.';
    r[5] = 'shipped'; action = 'Shipped';
  } else if (act === 'REJECT') {
    if (st !== 'wait' && st !== 'recv') return r[0] + ' is ' + woSay_(r) + '.';
    if (!ev.reason) return 'Say why the net is rejected.';
    caused = s > 0 ? String(r[12 + s - 1] || '') : ''; r[5] = 'rejected'; r[17] = ev.reason; r[10] = ''; action = 'Reject';
  } else if (act === 'BACK') {
    var to = Math.round(Number(ev.to));
    if (st !== 'wait' && st !== 'recv') return r[0] + ' is ' + woSay_(r) + '.';
    if (winStep_(r[3]) && (to === 2 || to === 3)) return 'A window net has only Cutting, Stitching and Packing.';
    if (!(to >= 0 && to < s) || s > WO_RACK) return 'A net can only go back to an earlier step.';
    if (!ev.reason) return 'Say why the net goes back.';
    caused = String(r[12 + to] || ''); for (var k = to; k < 5; k++) r[12 + k] = '';
    r[4] = to; r[5] = 'wait'; r[10] = ''; r[11] = (Number(r[11]) || 0) + 1; r[17] = ev.reason; action = 'Rework';
  } else return 'Unknown step.';
  r[6] = who; r[7] = t;
  woSet_(i, r);
  W.prod.push(prodRow_(ev, t, who, r, step, action, { id: x.id, min: min, box: box, caused: caused, station: x.station, before: before, after: woState_(r) }));
  if (act === 'RECV') dl(t, who, s, 4, 1);
  if (act === 'DONE') dl(t, who, s, 5, 1, min);
  if (action === 'Rack-in' || action === 'Ready') dl(t, who, WO_RACK, 5, 1); // the last step after Packing counts once per net
  if (caused) dl(t, caused, act === 'BACK' ? Math.round(Number(ev.to)) : s - 1, act === 'BACK' ? 9 : 8, 1);
  if (act === 'RACKIN') { // into stock, the same way as IN: the total and the box number go up
    stock_(r[3], '', 1, 'add', 'Rack-in ' + r[0], t);
    countAdd_(box, r[3], '', 1, false, t, who, ev.id, 'In boxes');
    if (box !== 'TOP') { var bx = findRow_('Boxes', box); if (bx && bx.values[1] === 'empty') box_(box, 'full', r[3], r[1], '', t, who); }
    sheet_('Scans').appendRow([ev.id, t, 'WOIN', who, workerName_(who), r[1], r[3], '', 1, '', box, 'Rack-in ' + r[0], x.station || '', '']);
  }
  woOrderUpdate_(r[1], t);
  return null;
}
function woApply_(ev, me, station) {
  var t = ev.t ? new Date(ev.t) : new Date(), W = woLoad_();
  ev.who = me.id;
  if (me.level !== 'Owner' && woTrialEv_(ev, W)) return ev.code ? 'Work order net ' + ev.code + ' not found.' : 'Work order ' + (ev.order || '') + ' not found.'; // trial orders: the owner's only
  if (ev.type === 'WOSTEP') {
    var c = woParse_(ev.code), i = c ? W.idx[c.base] : null;
    if (i == null) { var ol = cusOldOf_(String(ev.code || '').trim()); return ol ? 'Changed: ' + ev.code + ' is an old label. Use the CH' + ol.ch + ' label (' + ol.code + ').' : 'Work order net ' + (ev.code || '') + ' not found.'; }
    if (c.label < (Number(W.r[i][9]) || 1)) return 'Old label ' + ev.code + ': it was printed again, use the new label.';
    woPrinted_(String(W.r[i][1])); // a net was scanned, so its labels exist
    var cur = woState_(W.r[i]);
    if (ev.from && (Number(ev.from[0]) !== cur[0] || String(ev.from[1]) !== cur[1])) return W.r[i][0] + ' is ' + woSay_(W.r[i]) + '.';
    return woOne_(ev, t, i, me.id, ev.act, { station: station, mgr: atLeast_(me.level, 'Manager') });
  }
  if (ev.type === 'WOBULK') { // a manager does a whole order (or the nets ticked) at once, for the person who did the work
    var list = (W.byOrder[ev.order] || []).slice(), want = ev.nos ? {} : null, n = 0, who = ev['for'] ? String(ev['for']) : me.id, s0 = Number(ev.step);
    if (!list.length) return 'Work order ' + ev.order + ' not found.';
    if (ev['for'] && !findRow_('Workers', badge_(who))) return 'Unknown employee number ' + who + '.';
    who = badge_(who);
    // Received / Done at a step; Ready (packed nets kept apart for FBA, bulk or hold); Shipped (ready nets);
    // Rack-in only of ready nets and only onto the top of the racks (a packed net goes into its box one by one)
    var from = { RECV: 'wait', DONE: 'recv', READY: 'wait', SHIP: 'ready', RACKIN: 'ready' }[ev.act];
    if (!from) return 'Only Received, Done, Ready, Shipped or Move to the top can be done for a whole order.';
    if (ev.act === 'READY' && !WO_APART[String(ev.dest || '')]) return 'Pick where the nets go.';
    if (ev.act === 'RACKIN' && String(ev.loc || '').toUpperCase() !== 'TOP') return 'A whole order can only be moved onto the top of the racks.';
    if (ev.act === 'READY' || ev.act === 'SHIP' || ev.act === 'RACKIN') s0 = ev.act === 'READY' ? WO_RACK : 6;
    if (want) ev.nos.forEach(function (k) { want[Number(k)] = 1; });
    list.forEach(function (j) {
      var r = W.r[j], st = woState_(r);
      if (want && !want[Number(r[2])]) return;
      if (st[0] !== s0 || st[1] !== from) return;
      woOne_(ev, t, j, who, ev.act, { id: ev.id + '#' + (++n), station: station, mgr: true });
    });
    if (!n) return 'No net of ' + ev.order + ' is waiting for that step.';
    return null;
  }
  if (ev.type === 'WODEST') { // a manager changes where an order goes (purpose, FBA shipment ID or buyer, comment)
    var di = W.oidx[ev.order]; if (di == null) return 'Work order ' + ev.order + ' not found.';
    var pp = String(ev.purpose || ''); if (WO_PURPOSE.indexOf(pp) < 0) return 'Pick where the order goes.';
    if (woPurpose_(W.o[di]) === 'Custom') return ev.order + ' is a custom order for a customer: it always goes to that customer.';
    var od = W.o[di], was = woPurpose_(od) + (od[14] ? ' ' + od[14] : '');
    od[13] = pp; od[14] = String(ev.ref || '').slice(0, 60); if (ev.comment != null) od[11] = String(ev.comment).slice(0, 200); W.odirty[di] = 1;
    var moved2 = 0;
    if (WO_APART[pp]) (W.byOrder[ev.order] || []).forEach(function (j) { // nets already kept apart follow the order
      var r = W.r[j]; if (String(r[5]) !== 'ready' || (String(r[18]) === pp && String(r[19]) === od[14])) return;
      var nr = r.slice(); nr[18] = pp; nr[19] = od[14]; woSet_(j, nr); moved2++;
    });
    W.prod.push([ev.id, t, me.id, workerName_(me.id), ev.order, '', od[1], '', 'Goes to: ' + was + ' -> ' + pp + (od[14] ? ' ' + od[14] : '') + (moved2 ? ' (' + moved2 + ' ready nets)' : ''), '', '', ev.reason || '', '', me.id, station, '', '', '']);
    return null;
  }
  if (ev.type === 'WOSET') { // a manager puts nets at a step (move back, fix a wrong scan, bring a rejected net back)
    var to = Math.round(Number(ev.step)), sto = String(ev.status || 'wait'), m = 0;
    if (!(to >= 0 && to <= WO_RACK) || ['wait', 'recv', 'rejected'].indexOf(sto) < 0 || (sto === 'recv' && to >= WO_RACK)) return 'Pick a step.';
    if (!ev.reason) return 'Say why.';
    (ev.codes || []).forEach(function (code) {
      var p = woParse_(code), j = p ? W.idx[p.base] : null; if (j == null) return;
      var r = W.r[j].slice(), before = r.slice(4);
      if (String(r[5]) === 'racked') return; // on the rack: that is stock now (undo the rack-in, or use OUT)
      if (winStep_(r[3]) && (to === 2 || to === 3)) return; // a window net has no Stitch sides or Final finishing
      if (sto !== 'rejected') { for (var k = to; k < 5; k++) r[12 + k] = ''; r[4] = to; }
      r[5] = sto; r[10] = sto === 'recv' ? t : ''; r[6] = me.id; r[7] = t; r[17] = sto === 'rejected' ? ev.reason : r[17];
      woSet_(j, r);
      W.prod.push(prodRow_(ev, t, me.id, r, Number(r[4]), 'Fix: ' + (sto === 'rejected' ? 'rejected' : (sto === 'recv' ? 'received at ' : 'waiting for ') + WO_STEPS[to]), { id: ev.id + '#' + (++m), station: station, before: before, after: woState_(r) }));
      woOrderUpdate_(r[1], t);
    });
    if (!m) return 'Nothing to change (nets on the rack are stock: undo the rack-in or use OUT).';
    return null;
  }
  if (ev.type === 'WOREPRINT') { // a new label for a lost or torn one: the old label stops working
    if (!canLabels_(me)) return 'Only a manager, or someone with label printing today, can print labels.';
    var q = woParse_(ev.code), ri = q ? W.idx[q.base] : null; if (ri == null) return 'Work order net ' + (ev.code || '') + ' not found.';
    var rr = W.r[ri].slice(), lab = Math.max(Number(rr[9]) || 1, Math.round(Number(ev.label) || 0));
    if (lab <= (Number(rr[9]) || 1)) return null; // already printed again
    rr[9] = lab; woSet_(ri, rr); woPrinted_(String(rr[1]));
    W.prod.push(prodRow_(ev, t, me.id, rr, null, 'Reprint label ' + lab, { station: station }));
    return null;
  }
  if (ev.type === 'WODUE') {
    var oi = W.oidx[ev.order]; if (oi == null) return 'Work order ' + ev.order + ' not found.';
    W.o[oi][6] = ev.due ? new Date(ev.due) : ''; W.odirty[oi] = 1;
    W.prod.push([ev.id, t, me.id, workerName_(me.id), ev.order, '', W.o[oi][1], '', 'Due ' + (ev.due ? Utilities.formatDate(new Date(ev.due), Session.getScriptTimeZone(), 'dd MMM HH:mm') : 'none'), '', '', ev.reason || '', '', me.id, station, '', '', '']);
    return null;
  }
  if (ev.type === 'WORIGHT') {
    var b = badge_(ev.badge); if (!findRow_('Workers', b)) return 'Unknown employee number ' + ev.badge + '.';
    var last = rightsSet_(b, !!ev.on, ev.days);
    W.prod.push([ev.id, t, b, workerName_(b), '', '', '', '', ev.on ? 'Label printing: given until ' + last : 'Label printing: taken away', '', '', '', '', me.id, station, '', '', '']);
    return null;
  }
  if (ev.type === 'WOFIXRIGHT') {
    var fb = badge_(ev.badge); if (!findRow_('Workers', fb)) return 'Unknown employee number ' + ev.badge + '.';
    fixRightsSet_(fb, !!ev.on);
    W.prod.push([ev.id, t, fb, workerName_(fb), '', '', '', '', ev.on ? 'Fix custom order changes: given' : 'Fix custom order changes: taken away', '', '', '', '', me.id, station, '', '', '']);
    return null;
  }
  if (ev.type === 'WOSHORT') return woShort_(ev, me, t, station);
  if (ev.type === 'WOPRINTED') return woPrintedEv_(ev, me, t, station);
  if (ev.type === 'WOUNDO') return woUndo_(ev, me, t, station);
  if (ev.type === 'WODELETE') return woDelete_(ev, me, t, station);
  if (ev.type === 'WONETDEL') return woNetDel_(ev, me, t, station);
  if (ev.type === 'WOCLOSE') return woClose_(ev, me, t, station);
  if (ev.type === 'WOLEFT') return loEvent_(ev, me, t, station);
  return 'Unknown work order scan.';
}
// a manager marks an order complete (version 19): its nets were made and put into stock by hand, without scans. Every net still in
// production (waiting or received at a step) is closed. Stock and the people's numbers do not change. Each net's row in Production
// keeps where it was, so a manager can put it back with Change.
function woClose_(ev, me, t, station) {
  var why = String(ev.reason || '').trim().slice(0, 200); if (!why) return 'Say why the order is marked complete.';
  var W = woLoad_(), order = String(ev.order || ''), n = 0;
  if (W.oidx[order] == null) return 'Work order ' + order + ' not found.';
  (W.byOrder[order] || []).forEach(function (j) {
    var r = W.r[j].slice(), before = r.slice(4), st = String(r[5] || 'wait');
    if (st !== 'wait' && st !== 'recv') return;
    r[5] = 'closed'; r[10] = ''; r[6] = me.id; r[7] = t; r[17] = why;
    woSet_(j, r);
    W.prod.push(prodRow_(ev, t, me.id, r, Number(r[4]), 'Completed by hand', { id: ev.id + '#' + (++n), station: station, before: before, after: woState_(r) }));
  });
  if (!n) return 'No net of ' + order + ' is left in production.';
  woOrderUpdate_(order, t);
  sheet_('Scans').appendRow([ev.id, t, 'WOCLOSE', me.id, workerName_(me.id), order, '', '', 0, '', '', 'Marked complete: ' + order + ' · ' + n + ' net(s) closed, stock unchanged · reason: ' + why, station, why]);
  return null;
}
// pick list short (version 15, managers): send nets of one size and colour to production from the pick list. It makes a door work
// order for the rack, labels not printed yet; whoever prints labels prints them on the Work orders page. More nets for the same size and
// colour go into that order while its labels are not printed. ev.owed = nets the pick list is short of: Rack-in says "N owed, ship first".
function woShort_(ev, me, t, station) {
  var W = woLoad_(), id = String(ev.net || ''), q = Math.round(Number(ev.qty)), owed = Math.max(0, Math.min(q, Math.round(Number(ev.owed) || 0)));
  if (!stockNet_(id)) return 'Not a door or window net.';
  if (isWinNet_(id) && !winCan_(me)) return 'Window racks are not open yet.';
  if (!(q >= 1 && q <= WO_MAX)) return '1 to ' + WO_MAX + ' nets.';
  var hit = null;
  W.o.forEach(function (o, i) { if (o[0] && String(o[18]) === 'wait' && String(o[7]) !== 'done' && String(o[1]) === id && (Number(o[3]) || 0) + q <= WO_MAX) hit = i; });
  if (hit != null) {
    var o = W.o[hit], was = Number(o[3]) || 0;
    woResize_(hit, was + q); o[19] = (Number(o[19]) || 0) + owed;
    W.prod.push([ev.id, t, me.id, workerName_(me.id), o[0], '', id, '', 'Pick list short: ' + q + ' more nets (' + was + ' -> ' + (was + q) + ')' + (owed ? ' · ' + owed + ' owed' : ''), '', '', '', '', me.id, station, '', '', '']);
    return null;
  }
  var due = ev.due ? new Date(ev.due) : '';
  woNew_({ lines: [{ net: id, qty: q, netName: String(ev.netName || '') }], qty: q, purpose: 'Rack', ref: '', note: String(ev.comment || 'Pick list short').slice(0, 200), due: due && !isNaN(due.getTime()) ? due.toISOString() : '' },
    t, me, ev.id, { full: ev.id, wait: true, owed: owed, station: station });
  return null;
}
// the labels of an order were printed. ev.qty = how many labels: if more nets were added since (that phone had an older copy), the
// printed labels keep working and the nets added after them become a new order, labels not printed yet.
function woPrintedEv_(ev, me, t, station) {
  if (!canLabels_(me)) return 'Only a manager, or someone with label printing today, can print labels.';
  var W = woLoad_(), oi = W.oidx[ev.order]; if (oi == null) return 'Work order ' + ev.order + ' not found.';
  var o = W.o[oi], q = Number(o[3]) || 0, p = Math.round(Number(ev.qty)) || q, extra = '';
  if (String(o[18]) === 'wait' && p >= 1 && p < q && (W.byOrder[o[0]] || []).every(function (i) { return String(W.r[i][5]) === 'wait' && !Number(W.r[i][4]); })) {
    var owed = Number(o[19]) || 0, net = String(o[1]), list = (W.byOrder[o[0]] || []).slice();
    var keep = [], move = [];
    list.forEach(function (i) { (Number(W.r[i][2]) <= p ? keep : move).push(i); });
    move.forEach(function (i) { var b = []; delete W.idx[W.r[i][0]]; for (var k = 0; k < WO_N; k++) b.push(''); woSet_(i, b); }); // woNew_ makes fresh rows for these nets
    W.byOrder[o[0]] = keep; woResize_(oi, p); o[19] = Math.min(owed, p); // the printed nets keep their numbers 1..p
    var row = woNew_({ lines: [{ net: net, qty: q - p, netName: String(o[2] || '') }], qty: q - p, purpose: 'Rack', ref: '', note: String(o[11] || ''), due: o[6] ? iso_(o[6]) : '' },
      t, me, '', { full: ev.id + '#new', wait: true, owed: Math.max(0, owed - p), station: station });
    extra = ' · ' + (q - p) + ' nets added after it moved to ' + row[0];
  }
  woPrinted_(String(o[0]));
  W.prod.push([ev.id, t, me.id, workerName_(me.id), o[0], '', o[1], '', 'Labels printed: ' + (Number(o[3]) || 0) + extra, '', '', '', '', me.id, station, '', '', '']);
  return null;
}
// undo a work order scan (your own, within 15 minutes on your phone; a manager any): the net goes back to where it was,
// the person's numbers go down again, and a rack-in comes off stock and the box
function woUndo_(ev, me, t, station) {
  var W = woLoad_(), P = sheet_('Production'), n = P.getLastRow(); if (n < 2) return 'Nothing to undo.';
  var k = Math.min(n - 1, 5000), first = n - k + 1, v = P.getRange(first, 1, k, WO_P).getValues(), hit = [];
  v.forEach(function (r, j) { var id = String(r[0]); if (id === ev.undoes || id.indexOf(ev.undoes + '#') === 0) hit.push({ r: r, row: first + j }); });
  if (!hit.length) return 'That scan is not saved yet, or too old to undo.';
  if (!atLeast_(me.level, 'Manager') && hit.some(function (h) { return String(h.r[13]) !== me.id; })) return 'You can undo only your own scans.';
  if (!atLeast_(me.level, 'Manager') && hit.some(function (h) { return t.getTime() - new Date(h.r[1]).getTime() > 20 * 60000; })) return 'Too late to undo (15 minutes). Ask a manager.';
  if (hit.some(function (h) { return h.r[17]; })) return 'That scan was already undone.';
  var bad = hit.filter(function (h) { var j = W.idx[h.r[5]]; return h.r[15] && (j == null || JSON.stringify(woState_(W.r[j])) !== String(h.r[16])); });
  if (bad.length) return 'Cannot undo: ' + bad[0].r[5] + ' has moved on since then.';
  hit.reverse().forEach(function (h) {
    var x = h.r, j = W.idx[x[5]], when = new Date(x[1]), step = WO_STEPS.indexOf(String(x[7]));
    if (j != null && x[15]) { var r = W.r[j].slice(0, 4).concat(JSON.parse(x[15])); while (r.length < WO_N) r.push(''); woSet_(j, r); woOrderUpdate_(r[1], t); }
    if (x[8] === 'Received') daily_(when, String(x[2]), step, 4, -1);
    if (x[8] === 'Done') daily_(when, String(x[2]), step, 5, -1, x[9] === '' ? null : Number(x[9]));
    if (x[8] === 'Rack-in' || x[8] === 'Ready') daily_(when, String(x[2]), WO_RACK, 5, -1);
    if (x[12]) daily_(when, String(x[12]), x[8] === 'Rework' ? JSON.parse(x[16])[0] : step - 1, x[8] === 'Rework' ? 9 : 8, -1);
    if (x[8] === 'Rack-in' || x[8] === 'Move to rack') {
      stock_(String(x[6]), '', -1, 'add', 'Undo rack-in ' + x[5], t);
      takeOff_(String(x[10]), String(x[6]), 1, t, me.id, ev.id);
      var sr = findRow_('Scans', x[0]); if (sr && String(sr.values[11]).indexOf(' · UNDONE') < 0) sheet_('Scans').getRange(sr.row, 12).setValue(String(sr.values[11]) + ' · UNDONE');
      sheet_('Scans').appendRow([ev.id, t, 'WOUNDO', me.id, workerName_(me.id), x[4], x[6], '', -1, '', x[10], 'Undo rack-in ' + x[5] + (ev.reason ? ' · reason: ' + ev.reason : ''), station, ev.reason || '']);
    }
    W.undone.push({ row: h.row, t: t });
    W.prod.push([ev.id + (hit.length > 1 ? '#' + h.row : ''), t, me.id, workerName_(me.id), x[4], x[5], x[6], x[7], 'Undo ' + x[8], '', x[10], ev.reason || '', '', me.id, station, '', '', '']);
  });
  return null;
}
// delete work orders (manager or owner): ev.orders = the ones ticked, or ev.all. ev.stockOff: nets already racked in come off
// stock and off their box again. ev.history (default yes): the step history and the people's numbers for these orders go too.
// ev.restart: when no order is left, the next order is WOMQD001 again. Every row removed is copied to "WO deleted" first.
function woDelete_(ev, me, t, station) {
  if (!String(ev.reason || '').trim()) return 'Say why the work orders are deleted.';
  woFlush_(); // earlier scans in this same call are written first
  var W = woLoad_(), want = {};
  if (ev.all) W.o.forEach(function (o) { if (o[0] && (me.level === 'Owner' || !woTrialO_(o))) want[o[0]] = 1; });
  else (ev.orders || []).forEach(function (id) { if (W.oidx[String(id)] != null) want[String(id)] = 1; });
  var ids = Object.keys(want).sort();
  if (!ids.length) return ev.all ? 'There are no work orders to delete.' : 'Those work orders are not there any more.';
  var keepHist = ev.history === false, who = workerName_(me.id), why = String(ev.reason).slice(0, 200), bak = [];
  function save(tab, row) { bak.push([t, who, why, tab, JSON.stringify(row)]); }
  // nets on the rack: stock and box numbers
  var done = rows_('WO nets done'), racked = {}, nRacked = 0, nNets = 0;
  W.r.concat(done).forEach(function (r) { if (!r[0] || !want[r[1]]) return; nNets++; if (String(r[5]) === 'racked') { nRacked++; var k = r[3] + '|' + (String(r[8]) === '2F' ? 'TOP' : String(r[8] || 'TOP')); racked[k] = (racked[k] || 0) + 1; } });
  var off = 0;
  if (ev.stockOff) Object.keys(racked).forEach(function (k) {
    var p = k.split('|'), s = findRow_('Stock', p[0]), have = s ? Number(s.values[2]) || 0 : 0, q = Math.min(racked[k], have);
    if (q > 0) { stock_(p[0], '', -q, 'add', 'Work order deleted', t); off += q; }
    takeOff_(p[1], p[0], racked[k], t, me.id, ev.id);
    sheet_('Scans').appendRow([ev.id + '-' + p[0] + '-' + p[1], t, 'WODEL', me.id, who, '', p[0], '', -q, '', p[1], 'Work order deleted: ' + racked[k] + ' racked net(s) taken off', station, why]);
  });
  // the people's numbers: take back what these orders added (scans already undone were taken back then)
  var P = rows_('Production'), keepP = [];
  P.forEach(function (x) {
    if (!x[0]) return;
    if (!want[String(x[4])] || keepHist) { keepP.push(x); return; }
    save('Production', x);
    if (x[17] || /^Undo /.test(String(x[8]))) return;
    var when = new Date(x[1]), step = WO_STEPS.indexOf(String(x[7]));
    if (x[8] === 'Received') daily_(when, String(x[2]), step, 4, -1);
    if (x[8] === 'Done') daily_(when, String(x[2]), step, 5, -1, x[9] === '' ? null : Number(x[9]));
    if (x[8] === 'Rack-in' || x[8] === 'Ready') daily_(when, String(x[2]), WO_RACK, 5, -1);
    if (x[12]) { var aft = []; try { aft = JSON.parse(x[16]); } catch (e) {} daily_(when, String(x[12]), x[8] === 'Rework' ? aft[0] : step - 1, x[8] === 'Rework' ? 9 : 8, -1); }
  });
  if (W.daily) writeRows_('Production daily', W.daily.rows, W.ddirty, WO_D);
  var keepN = W.r.filter(function (r) { if (!r[0]) return false; if (want[r[1]]) { save('WO nets', r); return false; } return true; });
  var keepD = done.filter(function (r) { if (!r[0]) return false; if (want[r[1]]) { save('WO nets done', r); return false; } return true; });
  var cusGone = [];
  var keepO = W.o.filter(function (o) { if (!o[0]) return false; if (want[o[0]]) { save('Work orders', o); (cusSubs_(o) || []).forEach(function (cg) { cusGone.push({ c: cg, text: '' }); }); return false; } return true; });
  if (ev.stockOff) { // the rack-in lines of these orders leave the scan log too (their stock change was just taken back)
    var sc = sheet_('Scans'), sr = rows_('Scans');
    for (var i = sr.length - 1; i >= 0; i--) if ((sr[i][2] === 'WOIN' || sr[i][2] === 'WOUNDO') && want[String(sr[i][5])]) { save('Scans', sr[i]); sc.deleteRow(i + 2); }
  }
  WO_ = null;
  if (bak.length) { var B = sheet_('WO deleted'), bl = B.getLastRow(); ensureRows_(B, bl + 1 + bak.length); B.getRange(bl + 1, 1, bak.length, 5).setValues(bak); }
  rewrite_('WO nets', keepN, WO_N); rewrite_('WO nets done', keepD, WO_N); rewrite_('Work orders', keepO, WO_O);
  if (!keepHist) rewrite_('Production', keepP, WO_P);
  var restarted = false;
  if (cusGone.length) cusWrite_(cusGone); // the order can be sent to production again from the order sheet
  if (ev.restart && !keepO.length) { PropertiesService.getScriptProperties().setProperty('WO_SEQ_MQD', '0'); PropertiesService.getScriptProperties().setProperty('WO_SEQ_MQW', '0'); restarted = true; }
  if (!ev.quiet) sheet_('Scans').appendRow([ev.id, t, 'WODEL', me.id, who, ids.length > 3 ? ids[0] + ' … ' + ids[ids.length - 1] : ids.join(', '), '', '', ids.length, '',
    '', 'Deleted ' + ids.length + ' work order(s), ' + nNets + ' nets' + (nRacked ? ', ' + nRacked + ' racked: ' + (ev.stockOff ? off + ' taken off stock' : 'stock kept') : '') + (keepHist ? ', step history kept' : '') + (restarted ? ', numbers start again at WOMQD001' : '') + ' · reason: ' + why, station, why]);
  return null;
}
function rewrite_(name, rows, width) { // replace every row under the titles
  var sh = sheet_(name), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, width).clearContent();
  if (rows.length) { ensureRows_(sh, rows.length + 1); txt_(sh, name, 2, rows.length); sh.getRange(2, 1, rows.length, width).setValues(rows.map(function (r) { var o = r.slice(0, width); while (o.length < width) o.push(''); return o; })); }
}
// make orders (manager, or label printing today). Each order gets the next number; one row per net, all written at once.
// An order is { lines: [{ net, qty }], purpose, ref, note, due } (version 14), or one line { net, qty } as before.
function woCreate_(me, body) {
  if (!canLabels_(me)) return { ok: false, error: 'Only a manager, or someone the manager gave label printing today, can make work orders.' };
  var W = woLoad_(), req = String(body.req || ''), t = new Date(), list = body.orders || [], out = [];
  if (req) { // the same request sent again (the answer got lost): give back the orders it made, never make them twice
    W.o.forEach(function (o) { if (String(o[12]) === req) out.push(woOrderOut_(o)); });
    if (out.length) return { ok: true, v: VERSION, orders: out, again: true };
  }
  if (!list.length || list.length > 100) return { ok: false, error: 'Make 1 to 100 orders at a time.' };
  var orders = [];
  for (var i = 0; i < list.length; i++) {
    var o = list[i], ls = o.lines && o.lines.length ? o.lines : [{ net: o.net, qty: o.qty, netName: o.netName }], tot = 0, merged = {}, keys = [];
    if (ls.length > 100) return { ok: false, error: 'Order ' + (i + 1) + ': 1 to 100 sizes and colours in one order.' };
    for (var j = 0; j < ls.length; j++) {
      var q = Math.round(Number(ls[j].qty)), id = String(ls[j].net || ''), at = ls.length > 1 ? 'Line ' + (j + 1) : 'Line ' + (i + 1);
      if (!stockNet_(id)) return { ok: false, error: at + ': not a door or window net.' };
      if (isWinNet_(id) && !winCan_(me)) return { ok: false, error: at + ': window racks are not open yet.' };
      if (j && isWinNet_(id) !== isWinNet_(ls[0].net)) return { ok: false, error: 'Order ' + (i + 1) + ': door nets and window nets go in separate orders.' }; // different steps
      if (!(q >= 1 && q <= WO_MAX)) return { ok: false, error: at + ': 1 to ' + WO_MAX + ' nets.' };
      if (!merged[id]) { merged[id] = { net: id, qty: 0, netName: ls[j].netName || '' }; keys.push(id); }
      merged[id].qty += q; tot += q;
    }
    if (tot > WO_MAX) return { ok: false, error: 'Order ' + (i + 1) + ': ' + tot + ' nets. One order has up to ' + WO_MAX + ' nets: split it.' };
    var pur = String(o.purpose || 'Rack'); if (WO_PURPOSE.indexOf(pur) < 0) pur = 'Rack';
    orders.push({ lines: keys.map(function (k) { return merged[k]; }), qty: tot, purpose: pur, ref: String(o.ref || '').slice(0, 60), note: String(o.note || '').slice(0, 200), due: o.due });
  }
  orders.forEach(function (o) {
    var row = woNew_(o, t, me, req, { id: body.req ? req + '-' : 'MK-', station: body.station || '' });
    out.push(woOrderOut_(row));
  });
  return { ok: true, v: VERSION, orders: out };
}
// the next order number (never used twice, also after orders were deleted, unless a manager restarts numbering)
function woNextCode_(win) { // doors WOMQD001 ..., window and exhaust nets WOMQW001 ... (version 27), each its own numbers
  var W = woLoad_(), pr = PropertiesService.getScriptProperties(), k = win ? 'WO_SEQ_MQW' : 'WO_SEQ_MQD', re = win ? /^WOMQW(\d+)$/ : /^WOMQD(\d+)$/, no = Number(pr.getProperty(k)) || 0;
  W.o.forEach(function (o) { var m = re.exec(String(o[0])); if (m) no = Math.max(no, Number(m[1])); });
  pr.setProperty(k, String(++no));
  return woCode_(no, win);
}
// make one order: o = { lines: [{ net, qty, netName }], qty, purpose, ref, note, due }. x.wait: labels not printed yet (version 15),
// x.owed: nets a pick list is short of. Returns the order row.
function woNew_(o, t, me, req, x) {
  var W = woLoad_(), q = o.qty, code = x.code || woNextCode_(isWinNet_(o.lines[0] && o.lines[0].net)), due = o.due ? new Date(o.due) : '', one = o.lines.length === 1;
  var row = [code, one ? o.lines[0].net : 'MIX', one ? o.lines[0].netName : o.lines.length + ' sizes', q, t, workerName_(me.id), due && !isNaN(due.getTime()) ? due : '', 'open', '', 0, 0, o.note, req,
    o.purpose, o.ref, o.lines.map(function (l) { return l.net + ':' + l.qty; }).join(','), 0, 0, x.wait ? 'wait' : '', x.owed || 0, x.custom ? JSON.stringify(x.custom) : ''];
  W.oidx[code] = W.o.length; W.odirty[W.o.length] = 1; W.o.push(row);
  W.byOrder[code] = [];
  var k = 0, each = x.nets || [];
  if (!x.nets) o.lines.forEach(function (l) { for (var c = 0; c < l.qty; c++) each.push({ net: l.net }); });
  each.forEach(function (e) {
    k++;
    var nr = [e.code || woNetCode_(code, k, q), code, k, e.net, 0, 'wait', '', '', '', 1, '', 0, '', '', '', '', '', '', '', e.ref || ''];
    W.idx[nr[0]] = W.r.length; W.byOrder[code].push(W.r.length); W.dirty[W.r.length] = 1; W.r.push(nr);
  });
  W.prod.push([x.full || x.id + code, t, me.id, workerName_(me.id), code, '', row[1], '', 'Order made: ' + q + ' nets' + (one ? '' : ' in ' + o.lines.length + ' sizes') + (x.wait ? ', labels not printed yet' : ', labels printed') +
    (o.purpose !== 'Rack' ? ' · for ' + o.purpose + (o.ref ? ' ' + o.ref : '') : '') + (x.owed ? ' · ' + x.owed + ' owed to a pick list' : ''), '', '', '', '', me.id, x.station || '', '', '', '']);
  return row;
}
// an order whose labels are not printed yet gets a new size (qty nets, numbered 1..qty again): the net codes follow, e.g. -07/25 -> -07/50
function woResize_(oi, qty) {
  var W = woLoad_(), o = W.o[oi], code = String(o[0]), list = W.byOrder[code] || [], net = String(o[1]);
  list.forEach(function (i) { var r = W.r[i].slice(); delete W.idx[r[0]]; r[0] = woNetCode_(code, r[2], qty); W.idx[r[0]] = i; woSet_(i, r); });
  for (var k = list.length + 1; k <= qty; k++) {
    var nr = [woNetCode_(code, k, qty), code, k, net, 0, 'wait', '', '', '', 1, '', 0, '', '', '', '', '', '', '', ''];
    W.idx[nr[0]] = W.r.length; list.push(W.r.length); W.dirty[W.r.length] = 1; W.r.push(nr);
  }
  W.byOrder[code] = list;
  o[3] = qty; o[15] = net + ':' + qty; W.odirty[oi] = 1;
}
// labels exist for this order now (printed, or a net of it was scanned): never merge more nets into it
function woPrinted_(order) { var W = woLoad_(), oi = W.oidx[order]; if (oi != null && String(W.o[oi][18]) === 'wait') { W.o[oi][18] = ''; W.odirty[oi] = 1; } }
function woLines_(o) { // [{ net, qty }] of an order: the Lines column, or the one net of an older order
  var s = String(o[15] || '');
  if (!s) return o[1] && o[1] !== 'MIX' ? [{ net: String(o[1]), qty: Number(o[3]) || 0 }] : [];
  return s.split(',').map(function (p) { var a = p.split(':'); return { net: a[0], qty: Number(a[1]) || 0 }; });
}
function woOrderOut_(o) { return { id: String(o[0]), net: String(o[1]), qty: Number(o[3]) || 0, created: iso_(o[4]), by: String(o[5] || ''), due: iso_(o[6]), state: String(o[7] || 'open'), finished: iso_(o[8]), racked: Number(o[9]) || 0, rejected: Number(o[10]) || 0, note: String(o[11] || ''),
  purpose: woPurpose_(o), ref: String(o[14] || ''), lines: woLines_(o), ready: Number(o[16]) || 0, shipped: Number(o[17]) || 0, wait: String(o[18]) === 'wait', owed: Number(o[19]) || 0, custom: cusOf_(o) }; }
// the nets of an order for the phones: [no, step, status, last by, last at, box, label, reworks, done by Cutting ... Packing, note, net, dest, ref, code]
function woNetsOut_(order) {
  var W = woLoad_();
  return (W.byOrder[order] || []).map(function (i) {
    var r = W.r[i];
    return [Number(r[2]), Number(r[4]) || 0, String(r[5] || 'wait'), String(r[6] || ''), iso_(r[7]), String(r[8] || ''), Number(r[9]) || 1, Number(r[11]) || 0, [r[12], r[13], r[14], r[15], r[16]].map(String), String(r[17] || ''), String(r[3] || ''), String(r[18] || ''), String(r[19] || ''), String(r[0] || '')];
  });
}
// what the phones get: open orders with every net (where it is, who has it), and orders finished in the last 30 days.
// Managers also get the last 35 days of production numbers. Workers never get the numbers per person.
function woRead_(me) {
  var W = woLoad_(), now = Date.now(), out = [];
  W.o.forEach(function (o) {
    if (!o[0]) return;
    if (woTrialO_(o) && me.level !== 'Owner') return; // trial work orders (Amazon orders, version 23): the owner's only
    var fin = o[8] ? new Date(o[8]).getTime() : 0;
    var apart = Number(o[16]) > 0; // nets kept apart for FBA, bulk or hold: shown until they are shipped
    if (String(o[7]) === 'done' && now - fin > 30 * 864e5 && !apart) return;
    var x = woOrderOut_(o);
    if (String(o[7]) !== 'done' || now - fin < 3 * 864e5 || apart) x.nets = woNetsOut_(o[0]);
    out.push(x);
  });
  var mgr = atLeast_(me.level, 'Manager'), since = day_(new Date(now - 35 * 864e5));
  return { orders: out, rights: { me: canLabels_(me), until: labelUntil_()[me.id] || '', ids: mgr ? rights_() : [], untilIds: mgr ? labelUntil_() : {}, fix: canFix_(me), fixIds: mgr ? fixRights_() : [] }, daily: mgr ? prodDaily_(function (d) { return d >= since; }) : [], left: loList_() };
}
// every night: the net rows of orders finished more than 14 days ago move to "WO nets done" (Production keeps every scan)
function woArchive_(t) {
  var W = woLoad_(), old = {}, keep = [], move = [];
  W.o.forEach(function (o) { if (String(o[7]) === 'done' && !(Number(o[16]) > 0) && o[8] && t.getTime() - new Date(o[8]).getTime() > WO_KEEP_DAYS * 864e5) old[o[0]] = 1; });
  if (!Object.keys(old).length) { WO_ = null; return; }
  W.r.forEach(function (r) { if (!r[0]) return; (old[r[1]] ? move : keep).push(r); });
  WO_ = null;
  if (!move.length) return;
  var D = sheet_('WO nets done'), dl = D.getLastRow(); ensureRows_(D, dl + 1 + move.length); txt_(D, 'WO nets done', dl + 1, move.length); D.getRange(dl + 1, 1, move.length, WO_N).setValues(move);
  var sh = sheet_('WO nets'), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, WO_N).clearContent();
  if (keep.length) { txt_(sh, 'WO nets', 2, keep.length); sh.getRange(2, 1, keep.length, WO_N).setValues(keep); }
}

// ---------- custom size orders (version 17, pilot) ----------
// The team keeps customer orders in their own Google Sheet (one tab for website orders, one for Amazon). The app reads it, never
// changes it except its own "App status" column at the end, and never copies a name, phone, email or address.
// A custom net's Net ID: CU-<D door | W window>-<height>x<width>-<unit>-<colour>-<velcro roll size or 0>-<R premium (was called royal) | C classic>,
// e.g. CU-W-116x112-CM-GREY-4690-C. Its barcode: the order number's digits + the net number in 3 digits (e.g. 6128002 = #6128, net 2).
var CUS_MAX_ORDERS = 100;     // customer orders sent at once (all in one CW order)
var CUS_WIN = ['BLACK', 'GREY', 'CREAM', 'WHITE'], CUS_DOOR = ['BLACK', 'BROWN', 'GREY'];
function cusNet_(id) { var m = /^CU-([DW])-([\d.]+)x([\d.]+)-([A-Z]+)-([A-Z]+)-([\d.]+)-([RC])$/.exec(String(id || '')); return m ? { door: m[1] === 'D', h: m[2], w: m[3], unit: m[4], col: m[5], vel: m[6], royal: m[7] === 'R' } : null; }
function cusWin_(id) { var c = cusNet_(id); return !!(c && !c.door); }
function stepName_(id, s) { return winStep_(id) && s === 1 ? 'Stitching' : WO_STEPS[s]; } // what people call the step
function winStep_(id) { return cusWin_(id) || isWinNet_(id); } // a custom window or a stock window/exhaust net (WOMQW, version 27)
function cusNext_(id, s) { return winStep_(id) && s === 1 ? 4 : s + 1; } // a window net: Cutting, Stitching, then Packing
function cusOf_(o) { if (String(o[13]) !== 'Custom' || !o[20]) return null; try { return JSON.parse(o[20]); } catch (e) { return null; } }
// version 18: one CW work order holds every customer order sent together: Custom column = { cw: 1, subs: [{ src, id, key, off, n0, rep, ship, rows, st }] }.
// A net's code (WO nets column A) is its barcode: the order number's digits + its net number over that customer order.
// The pilot orders of version 17 (C6128 ...) hold one customer order each and keep working.
function cusSubs_(o) { var c = cusOf_(o); if (!c) return null; if (c.subs) return c.subs; c.n0 = Number(o[3]) || 0; c.old = 1; return [c]; }
function cusSubOf_(subs, code) { // which customer order a net of a CW order belongs to (by its barcode)
  if (subs.length === 1 && subs[0].old) return subs[0];
  for (var i = 0; i < subs.length; i++) { var k = subs[i].key; if (code.length === k.length + 3 && code.indexOf(k) === 0) return subs[i]; }
  return null;
}
function cusNextCw_() { // CW001, CW002 ... never used twice
  var W = woLoad_(), pr = PropertiesService.getScriptProperties(), no = Number(pr.getProperty('WO_SEQ_CW')) || 0;
  W.o.forEach(function (o) { var m = /^CW(\d+)$/.exec(String(o[0])); if (m) no = Math.max(no, Number(m[1])); });
  pr.setProperty('WO_SEQ_CW', String(++no));
  return 'CW' + pad_(no, 3);
}
// a scanned custom barcode -> the net: the last 3 digits are the net number over the customer order (a replacement order goes on counting)
function cusParse_(code) {
  var W = woLoad_(), at = W.idx[code];
  if (at != null) return { base: code, order: String(W.r[at][1]), label: 1e6 }; // a net of a CW order (version 18)
  var key = code.slice(0, -3), g = Number(code.slice(-3)), hit = null;
  W.o.forEach(function (o) { var c = cusOf_(o); if (c && !c.subs && c.key === key && g > (c.off || 0) && g <= (c.off || 0) + (Number(o[3]) || 0)) hit = o; });
  if (!hit) return null;
  var no = g - (cusOf_(hit).off || 0);
  return { base: woNetCode_(String(hit[0]), no, Number(hit[3]) || 0), order: String(hit[0]), label: 1e6 }; // a label printed again has the same barcode
}
function cusCfg_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CUS_SHEET') || '{}'); } catch (e) { return {}; } }
function cusConfig_(me, body) { // Admin: which sheet and which tabs hold the custom orders
  if (!atLeast_(me.level, 'Admin')) return { ok: false, error: 'Only an admin can set the order sheet.' };
  var m = /\/d\/([\w-]{20,})/.exec(String(body.link || '')) || /^([\w-]{20,})$/.exec(String(body.link || '').trim());
  if (!m) return { ok: false, error: 'Paste the link of the order sheet.' };
  var tabs = (body.tabs || []).map(function (x) { return String(x).trim(); }).filter(Boolean).slice(0, 4);
  if (!tabs.length) return { ok: false, error: 'Type the tab names (Website and Amazon).' };
  var ss; try { ss = SpreadsheetApp.openById(m[1]); } catch (e) { return { ok: false, error: 'The app cannot open that sheet. It must be in the office Google account (the same one as the inventory sheet).' }; }
  var miss = tabs.filter(function (n) { return !ss.getSheetByName(n); });
  if (miss.length) return { ok: false, error: 'No tab called ' + miss.join(', ') + ' in that sheet. Check the spelling.' };
  PropertiesService.getScriptProperties().setProperty('CUS_SHEET', JSON.stringify({ id: m[1], tabs: tabs }));
  return { ok: true, v: VERSION, tabs: tabs };
}
function cusNorm_(h) { return String(h || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function cusCols_(hdr) { // find the columns by their titles, so moved or added columns do not matter
  var H = hdr.map(cusNorm_), f = function (t) { for (var i = 0; i < H.length; i++) if (t(H[i])) return i; return -1; };
  var c = { id: f(function (x) { return x === 'order id'; }), ship: f(function (x) { return x.indexOf('shipment date') >= 0; }), status: f(function (x) { return x === 'order status'; }),
    type: f(function (x) { return x.indexOf('product type') >= 0; }), prod: f(function (x) { return x.indexOf('production') >= 0; }), h: f(function (x) { return x.indexOf('height') >= 0; }),
    unit: f(function (x) { return x.indexOf('unit of measure') >= 0; }), col: f(function (x) { return x === 'color' || x === 'colour'; }), uq: f(function (x) { return x === 'unit qty'; }),
    tq: f(function (x) { return x === 'total qty'; }), vel: f(function (x) { return x.indexOf('velcro') >= 0; }), note: f(function (x) { return x.indexOf('seller note') >= 0; }), app: f(function (x) { return x === 'app status'; }) };
  c.w = -1;
  for (var i = 0; i < H.length; i++) if (i !== c.h && H[i].indexOf('width') >= 0 && H[i].indexOf('height') < 0) { c.w = i; break; }
  if (c.w < 0 && c.h >= 0) c.w = c.h + 1; // "Custom Size Height Width" over two columns
  return c;
}
function cusKey_(raw) { // the order number in the barcode: digits of an Amazon or website order; other ids get a number from the app
  var s = String(raw || ''), a = /\d{3}-\d{7}-\d{7}/.exec(s), w = /#\s*(\d{3,8})\b/.exec(s);
  if (a) return { key: a[0].replace(/-/g, ''), id: a[0] };
  if (w) return { key: w[1], id: '#' + w[1] };
  var line = s.split(/\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x && !/replac|missing/i.test(x); })[0] || s.trim();
  if (/^\d{4,8}$/.test(line)) return { key: line, id: '#' + line };
  return { key: '', id: line.replace(/^order id\s*-\s*/i, '').slice(0, 40) };
}
function cusShipT_(s) { // "Thu, 3 December, 2026" -> time, for sorting and the due time
  var m = /(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*,?\s+(\d{4})/.exec(String(s || '')), M = 'janfebmaraprmayjunjulaugsepoctnovdec';
  if (!m) { var d = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s || '')); return d ? new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), 18).getTime() : 0; }
  var mo = M.indexOf(m[2].toLowerCase()) / 3; return mo >= 0 ? new Date(Number(m[3]), mo, Number(m[1]), 18).getTime() : 0;
}
function cusNum_(v) { var s = String(v == null ? '' : v).replace(/,/g, '').trim(); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; }
function cusNumText_(n) { return String(Math.round(n * 100) / 100); }
// read the order sheet: every customer order marked Ready (not sent yet), with what is wrong in it. Nothing private leaves this function.
function cusScan_() {
  var cfg = cusCfg_(); if (!cfg.id) return { error: 'The order sheet is not set yet. An admin sets it on the Work orders page (Custom orders, Order sheet).', orders: [] };
  var ss; try { ss = SpreadsheetApp.openById(cfg.id); } catch (e) { return { error: 'The app cannot open the order sheet.', orders: [] }; }
  var W = woLoad_(), sent = {}; // order numbers already in the app: a second order for the same number must be a replacement
  W.o.forEach(function (o) { (cusSubs_(o) || []).forEach(function (c) { (sent[c.src + '|' + c.id] = sent[c.src + '|' + c.id] || []).push(String(o[0])); }); });
  var out = [], tabErr = [], hold = 0, already = 0, held = [];
  cfg.tabs.forEach(function (tab) {
    var sh = ss.getSheetByName(tab); if (!sh) { tabErr.push('No tab called ' + tab + '.'); return; }
    var n = sh.getLastRow(), wd = sh.getLastColumn(); if (n < 2) return;
    var v = sh.getRange(1, 1, n, wd).getDisplayValues(), c = cusCols_(v[0]);
    var need = [['id', 'Order ID'], ['h', 'Height'], ['unit', 'UNIT of Measure'], ['col', 'Color'], ['uq', 'Unit Qty'], ['prod', 'Production']].filter(function (k) { return c[k[0]] < 0; });
    if (need.length) { tabErr.push(tab + ': no ' + need.map(function (k) { return k[1]; }).join(', ') + ' column.'); return; }
    var cur = null, list = [], cell = function (r, k) { return c[k] >= 0 ? String(r[c[k]] == null ? '' : r[c[k]]).trim() : ''; };
    for (var i = 1; i < n; i++) {
      var r = v[i], id = cell(r, 'id'), hv = cell(r, 'h'), wv = cell(r, 'w');
      if (id) { cur = { tab: tab, row: i + 1, raw: id, ship: cell(r, 'ship'), status: cell(r, 'status'), prod: cell(r, 'prod'), app: cell(r, 'app'), note: cell(r, 'note'), tq: cell(r, 'tq'), lines: [] }; list.push(cur); }
      else if (!hv && !wv) { if (String(r[0] || '').trim()) cur = null; continue; } // a date line or an empty row ends the order above
      if (cur && (hv || wv)) cur.lines.push({ row: i + 1, h: hv, w: wv, unit: cell(r, 'unit'), col: cell(r, 'col'), qty: cell(r, 'uq'), vel: cell(r, 'vel'), type: c.type >= 0 ? cell(r, 'type') : 'Window', prod: cell(r, 'prod'), app: cell(r, 'app') });
    }
    list.forEach(function (o) {
      var marks = [o.prod].concat(o.lines.map(function (l) { return l.prod; })).map(function (x) { return x.toLowerCase(); });
      var chg = marks.some(function (x) { return /^change/.test(x); }), go = marks.some(function (x) { return /^(ready|go|yes)\b/.test(x); });
      var app = o.app || o.lines.some(function (l) { return l.app; }), was = (app || chg) ? cusSentOf_(W, o.tab, cusKey_(o.raw).id, o.row) : null;
      if (was) { // sent before: Change in the Production column and the app's own compare must agree (version 20)
        var c = cusCheck_(o, sent, true), d = cusDiff_(c, was);
        if (chg && d.diff) { c.change = d; c.problems = c.problems.concat(d.problems); out.push(c); return; }
        if (chg && !d.diff) { if (was.sub.ch) { already++; return; } c.change = d; c.problems = ['Production says Change, but nothing is different from what was sent in ' + was.cw + '. Check the size, colour and ship date in the sheet.']; out.push(c); return; }
        if (d.diff && go && !d.fewer) {
          if (was.sub.keep && was.sub.keep.sig === cusSig_(d)) { already++; return; } // Fix said: sheet mistake or replacement, the sent nets carry on (version 25)
          var other = c.problems.concat(d.problems), say = 'The sheet is different from what was sent in ' + was.cw + ', but Production does not say Change.';
          c.change = d; if (!other.length) d.ask = 1; // nothing else wrong: the Fix pop-up resolves it in the app
          c.problems = other.concat([say + (other.length ? ' Fix the row in the sheet first.' : '')]); out.push(c); return;
        }
        if (go) already++; return;
      }
      if (app) { if (go || chg) already++; return; }
      if (marks.some(function (x) { return /hold/.test(x); })) { hold++; var hc = cusCheck_(o, sent, true); held.push({ tab: o.tab, row: o.row, id: hc.id, ship: o.ship, shipT: hc.shipT, lines: hc.lines, total: hc.total, note: String(o.note || '').slice(0, 300) }); return; } // version 31: the list behind "N on hold"
      if (!go && !chg) return;
      out.push(cusCheck_(o, sent));
    });
  });
  out.sort(function (a, b) { return (a.shipT || 9e15) - (b.shipT || 9e15) || (a.tab < b.tab ? -1 : 1) || a.row - b.row; });
  held.sort(function (a, b) { return (a.shipT || 9e15) - (b.shipT || 9e15) || (a.tab < b.tab ? -1 : 1) || a.row - b.row; });
  return { orders: out, hold: hold, held: held, sent: already, tabErr: tabErr, tabs: cfg.tabs };
}
function cusCheck_(o, sent, chg) { // what production needs from one order, and what is wrong in it (the order cannot be sent until it is fixed)
  var k = cusKey_(o.raw), rep = !chg && /replac/i.test(o.raw + ' ' + o.note), bad = [], lines = [], total = 0;
  if (/cancel/i.test(o.status)) bad.push('Order status says cancelled.');
  if (!o.lines.length) bad.push('No size in this order.');
  o.lines.forEach(function (l) {
    var at = ' (row ' + l.row + ')', h = cusNum_(l.h), w = cusNum_(l.w), q = cusNum_(l.qty), u = l.unit.toUpperCase().replace(/[^A-Z]/g, '');
    u = /^(IN|INCH|INCHES)$/.test(u) ? 'IN' : /^(FT|FEET|FOOT|FEETS)$/.test(u) ? 'FT' : u === 'CM' ? 'CM' : u === 'MM' ? 'MM' : ''; // feet go to production as written (owner 9 Dec 2026)
    var t = /door/i.test(l.type) ? 'D' : /window|exhaust/i.test(l.type) ? 'W' : !l.type && /^\d{17}$/.test(k.key) ? 'W' : ''; // Amazon orders are never doors
    var raw = l.col.toUpperCase().replace(/\s+/g, ' ').trim(), royal = /ROYAL/.test(raw), col = raw.replace(/ROYAL|CLASSIC|PREMIUM/g, '').trim().replace('GRAY', 'GREY');
    if (!t) bad.push('Product type is not Door or Window' + at + '.');
    if (h == null || w == null || !h || !w) bad.push('Size is not a number: ' + (l.h || '?') + ' x ' + (l.w || '?') + at + '.');
    if (!u) bad.push('Unit must be CM, IN or FT, not "' + (l.unit || 'empty') + '"' + at + '.');
    if (t && (t === 'D' ? CUS_DOOR : CUS_WIN).indexOf(col) < 0) bad.push((t === 'D' ? 'A door net is Black, Brown or Grey' : 'A window net is Black, Grey, Cream or White') + ', not "' + (l.col || 'empty') + '"' + at + '.');
    if (t === 'D' && h != null && w != null && h < w) { var sw = h; h = w; w = sw; } // a door is always higher than wide: the bigger number is the height (owner 7 Dec 2026)
    if (t === 'D' && h != null && w != null && h === w) bad.push('A door is higher than it is wide, but height and width are both ' + l.h + at + '.');
    if (!(q >= 1 && q === Math.round(q))) bad.push('Unit Qty must be a whole number' + at + '.');
    var vel = cusNum_(l.vel); if (t === 'W' && !vel) bad.push('Velcro roll size missing' + at + '.');
    if (t === 'D' && royal === false && /royal/i.test(o.note) && !/classic/i.test(o.note)) royal = true;
    if (t === 'D' && /premium/i.test(l.type)) royal = true; else if (t === 'D' && /classic/i.test(l.type)) royal = false; // Product Type Door Classic / Door Premium decides (owner 28 Dec 2026); a plain Door keeps the old reading
    if (q >= 1) total += Math.round(q);
    lines.push({ row: l.row, door: t === 'D', h: h == null ? l.h : cusNumText_(h), w: w == null ? l.w : cusNumText_(w), unit: u || l.unit, col: col || l.col, royal: t === 'D' && royal, qty: q >= 1 ? Math.round(q) : 0, vel: t === 'W' && vel ? cusNumText_(vel) : '' });
  });
  var tq = cusNum_(o.tq); if (o.tq && tq !== total) bad.push('Total Qty is ' + o.tq + ' but the sizes add up to ' + total + '.');
  if (total > WO_MAX) bad.push('More than ' + WO_MAX + ' nets in one order.');
  var before = sent[o.tab + '|' + k.id] || [];
  if (before.length && !rep && !chg) bad.push('Already sent to production as ' + before.join(', ') + '. If the customer changed it, write Change in the Production column. If this is a replacement, write Replacement in the Order ID or the seller note.');
  return { tab: o.tab, row: o.row, id: k.id, key: k.key, rep: rep && before.length ? before.length : 0, ship: o.ship, shipT: cusShipT_(o.ship), lines: lines, total: total, problems: bad, rows: [o.row].concat(o.lines.map(function (l) { return l.row; })).filter(function (x, i, a) { return a.indexOf(x) === i; }) };
}
function cusList_(me) {
  if (!canLabels_(me) && !canFix_(me)) return { ok: false, error: 'Only a manager, or someone with label printing today, can see custom orders.' };
  var x = cusScan_(), L = loKept_(); x.orders.forEach(function (o) { delete o.rows; if (!o.change && !o.problems.length) o.left = loSuggest_(o, L); });
  return { ok: !x.error, error: x.error, v: VERSION, orders: x.orders, hold: x.hold || 0, held: x.held || [], sent: x.sent || 0, tabErr: x.tabErr || [], tabs: x.tabs || cusCfg_().tabs || [], admin: atLeast_(me.level, 'Admin'), fix: canFix_(me), send: canLabels_(me) };
}
function cusNetId_(l) { return 'CU-' + (l.door ? 'D' : 'W') + '-' + l.h + 'x' + l.w + '-' + l.unit + '-' + l.col + '-' + (l.vel || 0) + '-' + (l.royal ? 'R' : 'C'); }
// send ticked orders to production: body.pick = [{ tab, row, id }]. Checked again here against the sheet as it is now.
// Everything sent together becomes ONE work order CW001, CW002 ... (owner 2 Dec 2026), each net keeps its own barcode.
function cusSend_(me, body) {
  if (!canLabels_(me)) return { ok: false, error: 'Only a manager, or someone with label printing today, can send orders to production.' };
  var W = woLoad_(), req = String(body.req || ''), t = new Date(), out = [], refused = [];
  if (req) { W.o.forEach(function (o) { if (String(o[12]) === req) { var a = woOrderOut_(o); a.nets = woNetsOut_(o[0]); out.push(a); } }); if (out.length) return { ok: true, v: VERSION, orders: out, refused: [], again: true }; }
  var pick = (body.pick || []).slice(0, CUS_MAX_ORDERS); if (!pick.length) return { ok: false, error: 'Tick the orders to send.' };
  var x = cusScan_(); if (x.error) return { ok: false, error: x.error };
  var seq = PropertiesService.getScriptProperties(), subs = [], nets = [], lines = {}, keys = [], used = {}, due = 0, uses = [];
  W.o.forEach(function (a) { (cusSubs_(a) || []).forEach(function (c) { var u = used[c.key] = used[c.key] || { n: 0, top: 0 }; if (!c.amz) u.n++; u.top = Math.max(u.top, cusTop_(c)); }); }); // Amazon window nets (version 23) only keep the numbers apart
  pick.forEach(function (p) {
    var o = x.orders.filter(function (a) { return a.tab === p.tab && a.row === Number(p.row) && a.id === p.id; })[0];
    if (!o) { refused.push({ id: p.id, why: 'Not Ready in the sheet any more, already sent, or the rows moved. Check the order sheet again.' }); return; }
    if (o.problems.length) { refused.push({ id: o.id, why: o.problems[0] }); return; }
    if (nets.length + o.total > WO_MAX) { refused.push({ id: o.id, why: 'One work order holds up to ' + WO_MAX + ' nets: send this one next time.' }); return; }
    var key = o.key;
    if (!key) { var nx = (Number(seq.getProperty('CUS_SEQ')) || 0) + 1; seq.setProperty('CUS_SEQ', String(nx)); key = '0' + pad_(nx, 5); } // no order number in digits: the app gives one
    var u = used[key] = used[key] || { n: 0, top: 0 }, off = u.top;
    var sub = { src: o.tab, id: o.id, key: key, off: off, n0: o.total, rep: u.n, ship: o.ship, rows: o.rows, st: '' };
    if (p.lo && p.lo.length) uses.push({ o: o, lo: p.lo, from: nets.length });
    u.n++; u.top = off + o.total;
    var k = off;
    o.lines.forEach(function (l) {
      var id = cusNetId_(l);
      if (!lines[id]) { lines[id] = { net: id, qty: 0, netName: '' }; keys.push(id); } lines[id].qty += l.qty;
      for (var c = 0; c < l.qty; c++) nets.push({ net: id, code: key + pad_(++k, 3), ref: o.id });
    });
    if (o.shipT && (!due || o.shipT < due)) due = o.shipT;
    subs.push(sub);
  });
  if (!subs.length) return { ok: true, v: VERSION, orders: [], refused: refused };
  var code = cusNextCw_(), doors = nets.filter(function (n) { return cusNet_(n.net).door; }).length;
  var custom = { cw: 1, subs: subs };
  var row = woNew_({ lines: keys.map(function (k) { return lines[k]; }), qty: nets.length, purpose: 'Custom', ref: '', note: subs.length + ' customer order' + (subs.length > 1 ? 's' : '') + ' · ' + (doors ? doors + ' door' + (doors > 1 ? 's' : '') : '') + (doors && doors < nets.length ? ', ' : '') + (nets.length - doors ? (nets.length - doors) + ' window' + (nets.length - doors > 1 ? 's' : '') : ''), due: due ? new Date(due).toISOString() : '' },
    t, me, req, { id: 'CU-', station: body.station || '', code: code, custom: custom, nets: nets });
  var writes = subs.map(function (c) { c.st = cusText_(code, c.n0, 0, 0, 0, t); return { c: c, text: c.st }; });
  row[20] = JSON.stringify(custom);
  uses.forEach(function (u) { loUse_(u, nets, code, t, me); }); // left-over nets used for these orders (version 20)
  var outO = woOrderOut_(row); outO.nets = woNetsOut_(code); out.push(outO);
  cusWrite_(writes);
  return { ok: true, v: VERSION, orders: out, refused: refused };
}
function cusText_(code, all, ready, ship, rej, t, closed) { // what the team reads in the App status column
  var when = Utilities.formatDate(t, Session.getScriptTimeZone(), 'dd MMM HH:mm'), left = all - rej;
  if (closed && left > 0 && ready + ship + closed === left) return 'Completed by hand · ' + when;
  if (left > 0 && ship === left) return 'Shipped · ' + when + (rej ? ' · ' + rej + ' rejected' : '');
  if (left > 0 && ready + ship === left && !rej) return 'Ready to ship · ' + when;
  if (!ready && !ship && !rej) return 'Sent to production · ' + code + ' · ' + all + ' label' + (all > 1 ? 's' : '') + ' · ' + when;
  return 'In production · ' + (ready + ship) + ' of ' + all + ' ready' + (rej ? ' · ' + rej + ' rejected, make again' : '') + ' · ' + when;
}
function cusTrack_(o, t) { // a custom order changed: write the new status of each customer order in it into the order sheet (only when the words change)
  var subs = cusSubs_(o); if (!subs) return;
  var W = WO_, cnt = subs.map(function () { return { all: 0, ready: 0, ship: 0, rej: 0, closed: 0 }; }), base = function (s) { return String(s || '').split(' · ').slice(0, 2).join(' · '); }, ch = false;
  (W.byOrder[o[0]] || []).forEach(function (i) { var r = W.r[i], sb = cusSubOf_(subs, String(r[0])); if (!sb) return; var c = cnt[subs.indexOf(sb)], st = String(r[5]); c.all++; if (st === 'ready') c.ready++; else if (st === 'shipped') c.ship++; else if (st === 'rejected') c.rej++; else if (st === 'closed') c.closed++; });
  subs.forEach(function (sb, k) {
    var c = cnt[k]; if (!c.all) return;
    var txt = cusText_(String(o[0]), c.all, c.ready, c.ship, c.rej, t, c.closed);
    if (base(txt) === base(sb.st)) return;
    sb.st = txt; ch = true;
    (WO_.cus = WO_.cus || []).push({ c: sb, text: txt });
  });
  if (!ch) return;
  var c0 = cusOf_(o); o[20] = JSON.stringify(c0.subs ? (c0.subs = subs, c0) : (delete subs[0].n0, delete subs[0].old, subs[0]));
}
// a manager takes nets out of a custom order (a customer cancelled them): ev.order, ev.codes (barcodes), ev.reason. The order gets smaller;
// a customer order with no net left goes back to the order sheet (its App status is cleared, so it can be sent again). Rows go to "WO deleted".
function woNetDel_(ev, me, t, station) {
  if (!String(ev.reason || '').trim()) return 'Say why the net is taken out.';
  woFlush_();
  var W = woLoad_(), oi = W.oidx[String(ev.order || '')]; if (oi == null) return 'Work order ' + (ev.order || '') + ' not found.';
  var o = W.o[oi].slice(), subs = cusSubs_(o); if (!subs) return 'Only nets of a custom order can be taken out one by one.';
  var want = {}, gone = [], why = String(ev.reason).slice(0, 200), who = workerName_(me.id);
  (ev.codes || []).forEach(function (c) { var p = woParse_(c), i = p ? W.idx[p.base] : null; if (i != null && String(W.r[i][1]) === String(o[0])) want[i] = 1; });
  var keep = [];
  W.r.forEach(function (r, i) { if (!r[0]) return; if (want[i]) gone.push(r); else keep.push(r); });
  if (!gone.length) return 'Those nets are not in ' + o[0] + ' any more.';
  var left = keep.filter(function (r) { return String(r[1]) === String(o[0]); }), lines = {}, ks = [], clear = [];
  left.forEach(function (r) { var id = String(r[3]); if (!lines[id]) { lines[id] = 0; ks.push(id); } lines[id]++; });
  subs = subs.filter(function (sb) { var has = left.some(function (r) { return cusSubOf_(subs, String(r[0])) === sb; }); if (!has) clear.push({ c: sb, text: '' }); return has; });
  var B = sheet_('WO deleted'), bl = B.getLastRow(), bak = gone.map(function (r) { return [t, who, why, 'WO nets', JSON.stringify(r)]; });
  WO_ = null;
  rewrite_('WO nets', keep, WO_N);
  if (left.length) {
    o[3] = left.length; o[1] = ks.length === 1 ? ks[0] : 'MIX'; o[2] = ks.length === 1 ? '' : ks.length + ' sizes'; o[15] = ks.map(function (k) { return k + ':' + lines[k]; }).join(',');
    var c0 = cusOf_(o); o[20] = JSON.stringify(c0.subs ? (c0.subs = subs, c0) : c0);
    var W2 = woLoad_(), oj = W2.oidx[o[0]]; W2.o[oj] = o; W2.odirty[oj] = 1;
  } else { bak.push([t, who, why, 'Work orders', JSON.stringify(o)]); var W3 = woLoad_(); rewrite_('Work orders', W3.o.filter(function (x) { return x[0] && String(x[0]) !== String(o[0]); }), WO_O); WO_ = null; }
  ensureRows_(B, bl + 1 + bak.length); B.getRange(bl + 1, 1, bak.length, 5).setValues(bak);
  var W4 = woLoad_();
  if (left.length) { W4.prod.push([ev.id, t, me.id, who, o[0], '', o[1], '', 'Taken out: ' + gone.map(function (r) { return r[0]; }).join(', ') + ' · ' + left.length + ' nets left', '', '', why, '', me.id, station, '', '', '']); woOrderUpdate_(String(o[0]), t); }
  W4.cus = clear;
  woFlush_();
  sheet_('Scans').appendRow([ev.id, t, 'WONETDEL', me.id, who, String(o[0]), '', '', -gone.length, '', '', 'Taken out of ' + o[0] + ': ' + gone.length + ' net(s) · ' + (left.length ? left.length + ' left' : 'order removed') + ' · reason: ' + why, station, why]);
  return null;
}
// ---- version 20: changes after sending, and left-over nets ----
function cusTop_(c) { return Math.max((c.off || 0) + (Number(c.n0) || 0), Number(c.top) || 0); } // highest net number ever used for that order number
function cusSentOf_(W, src, id, row) { // the CW order that holds this customer order (sent from this row), and its part in it
  var hit = null, mine = null;
  W.o.forEach(function (o) { if (!o[0]) return; var c = cusOf_(o); if (!c || !c.subs) return; c.subs.forEach(function (sb) { if (sb.src === src && sb.id === id) { hit = { cw: String(o[0]), sub: sb }; if ((sb.rows || [])[0] === row) mine = hit; } }); });
  return mine || hit;
}
function cusNo_(sb, code) { return sb.nos && sb.nos[code] ? Number(sb.nos[code]) : Number(String(code).slice(-3)) - (sb.off || 0); } // net number on the label (1/2)
// the same net whichever way round height and width are written (owner 7 Dec 2026): a window 3x2 = 2x3, a door's bigger number is its height
function cusSame_(id) { var c = cusNet_(id); if (!c) return String(id); var a = Number(c.h), b = Number(c.w), lo = Math.min(a, b), hi = Math.max(a, b); return [c.door ? 'D' : 'W', hi, lo, c.unit, c.col, Number(c.vel) || 0, c.royal ? 'R' : 'C'].join('|'); }
function cusDiff_(c, was) { // the sheet now (c) against the nets the app has for that customer order
  var W = woLoad_(), app = [], sh = [], d = { cw: was.cw, ch: (was.sub.ch || 0) + 1, changed: [], added: [], fewer: 0, ship: null, problems: [], diff: false };
  (W.byOrder[was.cw] || []).forEach(function (i) { var r = W.r[i], code = String(r[0]); if (code.length === String(was.sub.key).length + 3 && code.indexOf(was.sub.key) === 0) app.push({ i: i, code: code, no: cusNo_(was.sub, code), net: String(r[3]), st: String(r[5]) }); });
  app.sort(function (a, b) { return a.no - b.no; });
  c.lines.forEach(function (l) { for (var q = 0; q < l.qty; q++) sh.push(cusNetId_(l)); });
  var left = app.slice(), rest = [];
  sh.forEach(function (id) { for (var j = 0; j < left.length; j++) if (cusSame_(left[j].net) === cusSame_(id)) { left.splice(j, 1); return; } rest.push(id); });
  left.forEach(function (a, j) { if (j < rest.length) d.changed.push({ code: a.code, no: a.no, was: a.net, now: rest[j], st: a.st, step: Number(W.r[a.i][4]) || 0 }); });
  d.added = rest.slice(left.length); d.fewer = Math.max(0, left.length - rest.length);
  if (String(c.ship || '').trim() !== String(was.sub.ship || '').trim()) d.ship = { was: was.sub.ship || '', now: c.ship || '' };
  d.diff = !!(d.changed.length || d.added.length || d.fewer || d.ship);
  if (d.fewer) d.problems.push('The sheet has ' + d.fewer + ' net' + (d.fewer > 1 ? 's' : '') + ' fewer than ' + was.cw + '. Take the extra net out on Work orders first (Take out).');
  if (d.changed.some(function (x) { return x.st === 'shipped'; })) d.problems.push('A net that changed is already shipped.');
  d.n = app.length; d.total = app.length + d.added.length;
  return d;
}
// "Make new labels" for a changed customer order (manager, or label printing today). The changed nets keep their step and get a new
// barcode that was never used before, and CH1, CH2 ... on the label. A new ship date: every net of that customer order gets a new label.
function cusChange_(me, body) {
  if (!canLabels_(me) && !canFix_(me)) return { ok: false, error: 'Only a manager, or someone with label printing today, can make new labels.' };
  var x = cusScan_(); if (x.error) return { ok: false, error: x.error };
  var o = x.orders.filter(function (a) { return a.tab === body.tab && a.row === Number(body.row) && a.id === body.id && a.change; })[0];
  if (!o) return { ok: false, error: 'This change is not in the order sheet any more, or it was already done. Check the order sheet again.' };
  if (o.problems.length) return { ok: false, error: o.problems[0] };
  var W = woLoad_(), d = o.change, oi = W.oidx[d.cw], t = new Date(); if (oi == null) return { ok: false, error: d.cw + ' not found.' };
  var row = W.o[oi], c0 = cusOf_(row), was = cusSentOf_(W, o.tab, o.id, o.row), sb = c0.subs.filter(function (a) { return was && a.key === was.sub.key && a.off === was.sub.off; })[0];
  if (!sb) return { ok: false, error: 'Check the order sheet again.' };
  var top = cusTop_(sb), ch = (sb.ch || 0) + 1, codes = [], wasText = [];
  sb.old = sb.old || {}; sb.chs = sb.chs || {}; sb.nos = sb.nos || {};
  var redo = d.changed.slice();
  if (d.ship) (W.byOrder[d.cw] || []).forEach(function (i) { var r = W.r[i], cd = String(r[0]); if (cd.length === String(sb.key).length + 3 && cd.indexOf(sb.key) === 0 && String(r[5]) !== 'shipped' && !redo.some(function (y) { return y.code === cd; })) redo.push({ code: cd, no: cusNo_(sb, cd), was: String(r[3]), now: String(r[3]) }); });
  redo.forEach(function (y) {
    var j = W.idx[y.code]; if (j == null) return;
    var r = W.r[j].slice(), nc = sb.key + pad_(++top, 3);
    delete W.idx[y.code]; r[0] = nc; r[3] = y.now; r[9] = 1; if (y.was !== y.now) r[17] = 'Changed CH' + ch + ': was ' + cusText2_(y.was);
    W.idx[nc] = j; woSet_(j, r);
    sb.old[y.code] = nc; sb.chs[nc] = ch; sb.nos[nc] = y.no; delete sb.chs[y.code]; delete sb.nos[y.code];
    Object.keys(sb.old).forEach(function (k) { if (sb.old[k] === y.code) sb.old[k] = nc; }); // an older label points to the newest one
    codes.push(nc); if (y.was !== y.now) wasText.push(y.no + ': ' + cusText2_(y.was) + ' -> ' + cusText2_(y.now));
  });
  var maxNo = 0, k = 0; (W.byOrder[d.cw] || []).forEach(function (i) { k = Math.max(k, Number(W.r[i][2]) || 0); var cd = String(W.r[i][0]); if (cd.indexOf(sb.key) === 0 && cd.length === String(sb.key).length + 3) maxNo = Math.max(maxNo, cusNo_(sb, cd)); });
  d.added.forEach(function (id) {
    var nc = sb.key + pad_(++top, 3), nr = [nc, d.cw, ++k, id, 0, 'wait', '', '', '', 1, '', 0, '', '', '', '', '', 'Added with CH' + ch, '', sb.id];
    W.idx[nc] = W.r.length; W.byOrder[d.cw].push(W.r.length); W.dirty[W.r.length] = 1; W.r.push(nr);
    sb.chs[nc] = ch; sb.nos[nc] = ++maxNo; codes.push(nc); wasText.push('new net ' + maxNo + ': ' + cusText2_(id));
  });
  if (!codes.length) return { ok: false, error: 'Nothing to change.' };
  sb.n0 = (Number(sb.n0) || 0) + d.added.length; sb.top = top; sb.ch = ch; if (d.ship) sb.ship = o.ship;
  var all = (W.byOrder[d.cw] || []).map(function (i) { return W.r[i]; }), per = {}, ks = [];
  all.forEach(function (r) { var id = String(r[3]); if (!per[id]) { per[id] = 0; ks.push(id); } per[id]++; });
  row[3] = all.length; row[1] = ks.length === 1 ? ks[0] : 'MIX'; row[2] = ks.length === 1 ? '' : ks.length + ' sizes'; row[15] = ks.map(function (id) { return id + ':' + per[id]; }).join(',');
  woOrderCount_(d.cw, t); // counts (an added net opens the order again); its App status words are replaced just below
  var txt = 'Changed · CH' + ch + ' · ' + codes.length + ' new label' + (codes.length > 1 ? 's' : '') + ' · ' + d.cw + ' · ' + Utilities.formatDate(t, Session.getScriptTimeZone(), 'dd MMM HH:mm');
  sb.rows = o.rows || sb.rows; sb.st = txt; row[20] = JSON.stringify(c0); W.odirty[oi] = 1;
  var say = 'Changed CH' + ch + ' ' + o.id + ': ' + (wasText.join('; ') || '') + (d.ship ? (wasText.length ? '; ' : '') + 'ship date ' + d.ship.was + ' -> ' + d.ship.now : '');
  W.prod.push(['CH-' + d.cw + '-' + sb.key + '-' + ch, t, me.id, workerName_(me.id), d.cw, '', row[1], '', say.slice(0, 480), '', '', '', '', me.id, body.station || '', '', '', '']);
  sheet_('Scans').appendRow(['CH-' + d.cw + '-' + sb.key + '-' + ch, t, 'WOCHANGE', me.id, workerName_(me.id), d.cw, '', '', codes.length, '', '', say.slice(0, 480), body.station || '', '']);
  (WO_.cus = WO_.cus || []).push({ c: sb, text: txt });
  woFlush_();
  var W2 = woLoad_(), outO = woOrderOut_(W2.o[W2.oidx[d.cw]]); outO.nets = woNetsOut_(d.cw);
  return { ok: true, v: VERSION, order: outO, codes: codes, ch: ch, changed: redo.filter(function (y) { return y.was !== y.now; }).map(function (y) { return { code: sb.old[y.code], no: y.no, was: y.was, now: y.now }; }) };
}
function cusText2_(id) { var c = cusNet_(id); return c ? c.h + 'x' + c.w + ' ' + c.unit + ' ' + c.col.charAt(0) + c.col.slice(1).toLowerCase() : id; }
function cusOldOf_(code) { // an old label of a changed net: { code: the label to use now, ch }
  if (!/^\d{6,}$/.test(code)) return null;
  var W = woLoad_(), hit = null;
  W.o.forEach(function (o) { var c = cusOf_(o); if (c && c.subs) c.subs.forEach(function (sb) { if (sb.old && sb.old[code]) hit = { code: sb.old[code], ch: (sb.chs || {})[sb.old[code]] || sb.ch || 1 }; }); });
  return hit;
}
// left-over custom nets: a made net nobody needs any more (the customer changed the order). Kept with where it sits, or scrapped.
function loRows_() { return rows_('Left-overs'); }
function loList_() { return loRows_().filter(function (r) { return r[0] && String(r[7]) === 'kept'; }).map(function (r) { return { id: String(r[0]), net: String(r[1]), from: String(r[3]), code: String(r[4]), made: iso_(r[5]), place: String(r[6] || ''), note: String(r[11] || '') }; }); }
function loKept_() { return loList_(); }
function loCm_(v, unit) { return Number(v) * (unit === 'IN' ? 2.54 : unit === 'FT' ? 30.48 : unit === 'MM' ? 0.1 : 1); }
// a kept left-over fits a needed net: same door or window, same colour, the same size or up to 2 inches (5.1 cm) bigger each way
function loFits_(have, need) {
  var a = cusNet_(have), b = cusNet_(need); if (!a || !b || a.door !== b.door || a.col !== b.col) return 0;
  var dh = loCm_(a.h, a.unit) - loCm_(b.h, b.unit), dw = loCm_(a.w, a.unit) - loCm_(b.w, b.unit);
  if (Math.abs(dh) < 0.05 && Math.abs(dw) < 0.05) return 2; // exactly that size
  return dh > -0.05 && dw > -0.05 && dh <= 5.1 && dw <= 5.1 ? 1 : 0; // bigger: trim it
}
function loSuggest_(o, L) { // left-overs that fit the nets of one order: [{ lo, net, exact, place, made, from }]
  var out = [], taken = {};
  o.lines.forEach(function (l) {
    var need = cusNetId_(l);
    for (var q = 0; q < l.qty; q++) {
      var best = null;
      L.forEach(function (x) { if (taken[x.id]) return; var f = loFits_(x.net, need); if (f && (!best || f > best.f)) best = { f: f, x: x }; });
      if (!best) break;
      taken[best.x.id] = 1; out.push({ lo: best.x.id, net: best.x.net, need: need, exact: best.f === 2, place: best.x.place, made: best.x.made, from: best.x.from });
    }
  });
  return out;
}
// used for a new order (cusSend_): the left-over takes the place of one new net. Exactly the size: it waits for Ready to ship.
// Bigger: it starts at Cutting to be trimmed. The left-over is marked used.
function loUse_(u, nets, code, t, me) {
  var W = woLoad_(), L = loRows_(), sh = sheet_('Left-overs'), done = {};
  u.lo.forEach(function (id) {
    var li = -1; L.forEach(function (r, i) { if (String(r[0]) === String(id) && String(r[7]) === 'kept') li = i; }); if (li < 0) return;
    for (var n = u.from; n < nets.length && nets[n].ref === u.o.id; n++) {
      if (done[n]) continue;
      var f = loFits_(String(L[li][1]), nets[n].net); if (!f) continue;
      var j = W.idx[nets[n].code]; if (j == null) continue;
      var r = W.r[j].slice(); r[4] = f === 2 ? WO_RACK : 0; r[5] = 'wait'; r[17] = 'Left-over ' + id + ' (' + cusText2_(String(L[li][1])) + ')' + (f === 2 ? '' : ': trim to size'); r[6] = me.id; r[7] = t;
      woSet_(j, r); done[n] = 1;
      sh.getRange(li + 2, 8, 1, 4).setValues([['used', t, workerName_(me.id), nets[n].code]]);
      W.prod.push(['LO-' + id, t, me.id, workerName_(me.id), code, nets[n].code, nets[n].net, '', 'Left-over ' + id + ' used' + (f === 2 ? '' : ', trim to size'), '', '', '', '', me.id, '', '', '', '']);
      return;
    }
  });
}
// WOLEFT (manager): act keep (a new left-over: ev.net, ev.from, ev.code, ev.place), scrap (a new one, or ev.lo already kept),
// place (ev.lo now sits at ev.place)
function loEvent_(ev, me, t, station) {
  var act = String(ev.act || ''), sh = sheet_('Left-overs'), who = workerName_(me.id), place = String(ev.place || '').trim().toUpperCase().slice(0, 40);
  if (act === 'keep' || (act === 'scrap' && !ev.lo)) {
    if (!cusNet_(ev.net)) return 'Not a custom net.';
    var L = loRows_(); if (L.some(function (r) { return String(r[11]).indexOf('#' + ev.id) >= 0; })) return null; // sent twice
    var no = 0; L.forEach(function (r) { var m = /^LO(\d+)$/.exec(String(r[0])); if (m) no = Math.max(no, Number(m[1])); });
    var id = 'LO' + pad_(no + 1, 3);
    sh.appendRow([id, String(ev.net), cusText2_(String(ev.net)), String(ev.from || ''), String(ev.code || ''), t, act === 'keep' ? place : '', act === 'keep' ? 'kept' : 'scrap', t, who, '', String(ev.note || '').slice(0, 150) + ' #' + ev.id]);
    sheet_('Scans').appendRow([ev.id, t, 'WOLEFT', me.id, who, String(ev.from || ''), String(ev.net), cusText2_(String(ev.net)), 1, '', place, (act === 'keep' ? 'Left-over kept ' + id + (place ? ' at ' + place : '') : 'Left-over scrapped ' + id) + ' (from ' + (ev.from || '') + ')', station, '']);
    return null;
  }
  var L2 = loRows_(), i = -1; L2.forEach(function (r, k) { if (String(r[0]) === String(ev.lo || '')) i = k; });
  if (i < 0) return 'Left-over ' + (ev.lo || '') + ' not found.';
  if (String(L2[i][7]) !== 'kept') return 'Left-over ' + ev.lo + ' is ' + L2[i][7] + ' already.';
  if (act === 'scrap') sh.getRange(i + 2, 8, 1, 3).setValues([['scrap', t, who]]);
  else if (act === 'place') { sh.getRange(i + 2, 7, 1, 4).setValues([[place, 'kept', t, who]]); }
  else return 'Unknown left-over action.';
  sheet_('Scans').appendRow([ev.id, t, 'WOLEFT', me.id, who, String(L2[i][3]), String(L2[i][1]), String(L2[i][2]), 1, '', place, act === 'scrap' ? 'Left-over scrapped ' + ev.lo : 'Left-over ' + ev.lo + ' now at ' + place, station, '']);
  return null;
}
// write the App status of orders into the order sheet. The rows are checked first: if someone added rows above, the order is found again
// by its order ID. A problem here never stops a scan.
function cusWrite_(list) {
  try {
    var cfg = cusCfg_(); if (!cfg.id) return;
    var ss = SpreadsheetApp.openById(cfg.id), tabs = {};
    list.forEach(function (u) {
      var c = u.c, tab = tabs[c.src];
      if (c.amz) return; // Amazon window nets (version 23) are not in the order sheet
      if (!tab) {
        var sh = ss.getSheetByName(c.src); if (!sh) return;
        var wd = sh.getLastColumn(), hdr = sh.getRange(1, 1, 1, wd).getDisplayValues()[0], cols = cusCols_(hdr);
        if (cols.app < 0) { cols.app = wd; sh.getRange(1, wd + 1).setValue('App status'); }
        var n = sh.getLastRow(), ids = n > 1 ? sh.getRange(1, cols.id + 1, n, 1).getDisplayValues().map(function (r) { return cusKey_(r[0]).id; }) : [];
        tab = tabs[c.src] = { sh: sh, cols: cols, ids: ids };
      }
      var first = c.rows[0], shift = 0;
      if (tab.ids[first - 1] !== c.id) { var at = tab.ids.indexOf(c.id); if (at < 0) return; shift = at + 1 - first; }
      c.rows.forEach(function (r) { tab.sh.getRange(r + shift, tab.cols.app + 1).setValue(u.text); });
    });
  } catch (e) {}
}

// ---------- Amazon orders (version 23, owner 13 Dec 2026) ----------
// Built hidden: in Trial only the Owner sees the page and Code.gs refuses everyone else. The owner later opens it to managers
// (who can give it to any worker) or to everyone. Amazon data comes from the office PC (the owner's SP-API app) when someone taps
// Refresh: the PC asks amazonFeedWanted every 20 s and posts the reports (amazonFeed). Only the columns in TABS are kept.
var AMZ_REPORTS = { WAITING_FOR_PICKUP: { tab: 'Amazon waiting', k: 'W' }, UNSHIPPED: { tab: 'Amazon unshipped', k: 'U' }, PICKED_UP: { tab: 'Amazon picked up', k: 'P' } };
var AMZ_MODES = ['trial', 'managers', 'everyone'];
var AMZ_WANT_MIN = 15;  // a refresh the PC has not answered after this long is forgotten
var AMZ_COL = { BK: 'BLACK', WH: 'WHITE', GR: 'GREY', CR: 'CREAM', YW: 'YELLOW' };
function amzProp_(k, d) { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || '') || d; } catch (e) { return d; } }
function amzPut_(k, v) { PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(v)); }
function amzCfg_() { var c = amzProp_('AMZ_CFG', {}); if (AMZ_MODES.indexOf(c.mode) < 0) c.mode = 'trial'; c.rights = c.rights || []; c.stock = c.stock || {}; return c; }
function amzState_() { var s = amzProp_('AMZ_STATE', {}); s.got = s.got || {}; s.gen = s.gen || {}; s.rows = s.rows || {}; s.by = s.by || {}; s.failR = s.failR || {}; return s; }
function amzTrial_() { return amzCfg_().mode === 'trial'; }
function amzCan_(me) { // who may open Amazon orders
  if (me.level === 'Owner') return true;
  var c = amzCfg_();
  if (c.mode === 'everyone') return true;
  return c.mode === 'managers' && (atLeast_(me.level, 'Manager') || c.rights.indexOf(me.id) >= 0);
}
function amzManage_(me) { return me.level === 'Owner' || (!amzTrial_() && atLeast_(me.level, 'Manager')); } // the stock switch and who has the page
function amzBrief_(me) { if (!amzCan_(me)) return null; var c = amzCfg_(); return { access: true, mode: c.mode, manage: amzManage_(me) }; }
function amzLog_(who, what) { sheet_('Amazon log').appendRow([new Date(), who, String(what).slice(0, 300)]); }
function woTrialO_(o) { var c = cusOf_(o); return !!(c && c.trial); }
function woTrialEv_(ev, W) { // does this work order event touch a trial order?
  var ids = [];
  if (ev.order) ids.push(String(ev.order));
  (ev.orders || []).forEach(function (x) { ids.push(String(x)); });
  [ev.code].concat(ev.codes || []).forEach(function (c) { if (!c) return; var p = woParse_(c), i = p ? W.idx[p.base] : null; if (i != null) ids.push(String(W.r[i][1])); });
  return ids.some(function (id) { var oi = W.oidx[id]; return oi != null && woTrialO_(W.o[oi]); });
}
// the office PC: { action: amazonFeedWanted | amazonFeed | amazonFeedFailed, key, report, generatedAt, rows }
function amzFeed_(body) {
  var key = PropertiesService.getScriptProperties().getProperty('AMZ_KEY') || '';
  if (!key || String(body.key || '') !== key) return { ok: false, error: 'Wrong feed key.' };
  var st = amzState_(), now = Date.now();
  if (body.action === 'amazonFeedWanted') {
    PropertiesService.getScriptProperties().setProperty('AMZ_SEEN', new Date().toISOString());
    var w = st.want ? new Date(st.want).getTime() : 0, open = w && now - w < AMZ_WANT_MIN * 6e4;
    var done = function (k) { var f = st.failR[k]; return (st.got[k] && new Date(st.got[k]).getTime() > w) || (f && f.want === st.want); }; // in, or the PC said it cannot get it (asked again at the next Refresh)
    if (!open) return { ok: true, want: false, reports: [] };
    var reps = []; // only the reports still missing (version 24)
    if (!done('W')) reps.push('WAITING_FOR_PICKUP');
    if (!done('U')) reps.push('UNSHIPPED');
    if (!done('P') && (!st.got.P || day_(new Date(st.got.P)) !== day_(new Date()))) reps.push('PICKED_UP'); // yesterday's pickups: on the first refresh of the day
    return { ok: true, want: reps.length > 0, since: st.want, reports: reps };
  }
  if (body.action === 'amazonFeedFailed') {
    st.fail = { at: new Date().toISOString(), report: String(body.report || '').slice(0, 40), why: String(body.why || body.error || '').slice(0, 300) };
    var FR = AMZ_REPORTS[st.fail.report]; st.fail.want = st.want || ''; if (FR) st.failR[FR.k] = st.fail; // for this Refresh only // per report (version 24)
    amzPut_('AMZ_STATE', st); amzLog_('Office PC', 'Could not get ' + st.fail.report + ': ' + st.fail.why);
    return { ok: true };
  }
  if (body.action === 'amazonFeed') return amzStore_(body.report, body.rows, 'Office PC', body.generatedAt);
  return { ok: false, error: 'Unknown action.' };
}
// keep the latest copy of one report, only the columns the app needs (never the buyer's name, phone, e-mail or address)
function amzStore_(report, rows, by, gen) {
  var R = AMZ_REPORTS[String(report || '')]; if (!R) return { ok: false, error: 'Unknown report ' + report + '.' };
  if (!Array.isArray(rows)) return { ok: false, error: 'rows must be a list.' };
  if (rows.length > 20000) return { ok: false, error: 'Too many rows.' };
  var cols = TABS[R.tab], out = [];
  rows.forEach(function (x) {
    if (!x || typeof x !== 'object') return;
    var low = {}; Object.keys(x).forEach(function (k) { low[String(k).toLowerCase().trim()] = x[k]; });
    if (!String(low['order-id'] || '').trim()) return;
    out.push(cols.map(function (c) { var v = low[c]; return v == null ? '' : String(v).trim().slice(0, 100); }));
  });
  rewrite_(R.tab, out, cols.length);
  var st = amzState_(); st.got[R.k] = new Date(Math.max(Date.now(), st.want ? new Date(st.want).getTime() + 1 : 0)).toISOString(); // always after the Refresh it answers st.gen[R.k] = String(gen || '').slice(0, 40); st.rows[R.k] = out.length;
  st.by[R.k] = by === 'Office PC' ? by : workerName_(by); st.failR[R.k] = null; // who brought it: the office PC or a person with a file (version 24)
  if (st.fail && AMZ_REPORTS[st.fail.report] && AMZ_REPORTS[st.fail.report].k === R.k) st.fail = null;
  amzPut_('AMZ_STATE', st);
  amzLog_(by, report + ': ' + out.length + ' rows');
  return { ok: true, v: VERSION, rows: out.length };
}
function amzStatus_() { var st = amzState_(); st.seen = PropertiesService.getScriptProperties().getProperty('AMZ_SEEN') || ''; return st; }
// "MQ-60x90-BK", "MQW-60x90-BK" -> window net; feet sizes (both sides under 11) are ready stock from FBA production, never made here
function amzSku_(sku) {
  var m = /^(MQW?)-(\d+(?:\.\d+)?)[xX](\d+(?:\.\d+)?)-(BK|WH|GR|CR|YW)$/.exec(String(sku || '').trim().toUpperCase());
  if (!m) return null;
  var h = Number(m[2]), w = Number(m[3]);
  return { pre: m[1], h: h, w: w, col: AMZ_COL[m[4]], c2: m[4], feet: h < 11 && w < 11, vel: Math.round(((h + w) * 2 + 13) * 10) };
}
function amzShip_(s) { // "2026-12-15T23:59:59+05:30" -> "15 Dec 2026" (custom labels read it as "15 Dec")
  var m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); if (!m) return String(s || '').slice(0, 20);
  return Number(m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1];
}
function amzRows_(tab) { var cols = TABS[tab]; return rows_(tab).filter(function (r) { return r[0]; }).map(function (r) { var o = {}; cols.forEach(function (c, i) { o[c] = String(r[i] == null ? '' : r[i]); }); return o; }); }
// orders in the custom order sheet (Amazon numbers only): what the team wrote, never names, phones or addresses
function amzCustom_(want) {
  var cfg = cusCfg_(), out = {}; if (!cfg.id) return out;
  var ss; try { ss = SpreadsheetApp.openById(cfg.id); } catch (e) { return out; }
  (cfg.tabs || []).forEach(function (tab) {
    var sh = ss.getSheetByName(tab); if (!sh) return;
    var n = sh.getLastRow(), wd = sh.getLastColumn(); if (n < 2) return;
    var v = sh.getRange(1, 1, n, wd).getDisplayValues(), c = cusCols_(v[0]); if (c.id < 0 || c.h < 0) return;
    var cell = function (r, k) { return c[k] >= 0 ? String(r[c[k]] == null ? '' : r[c[k]]).trim() : ''; }, cur = null;
    for (var i = 1; i < n; i++) {
      var r = v[i], raw = cell(r, 'id'), hv = cell(r, 'h'), wv = cell(r, 'w');
      if (raw) { var k = cusKey_(raw); cur = want[k.id] && !out[k.id] ? (out[k.id] = { tab: tab, prod: cell(r, 'prod'), app: cell(r, 'app'), ship: cell(r, 'ship'), lines: [] }) : null; }
      else if (!hv && !wv) { if (String(r[0] || '').trim()) cur = null; continue; }
      if (cur && (hv || wv)) {
        cur.lines.push({ h: hv, w: wv, unit: cell(r, 'unit').toUpperCase(), col: cell(r, 'col').toUpperCase(), qty: cell(r, 'uq'), type: c.type >= 0 ? cell(r, 'type') : '' });
        if (!cur.prod) cur.prod = cell(r, 'prod'); if (!cur.app) cur.app = cell(r, 'app');
      }
    }
  });
  return out;
}
function amzStock_() { // window stock in cm: the "Inventory(CM)" sheet the team keeps until the window racks are live (size down, colours across)
  var cfg = amzCfg_().stock, out = {}; if (!cfg.id) return { error: 'No stock sheet set.' };
  try {
    var sh = SpreadsheetApp.openById(cfg.id).getSheetByName(cfg.tab || 'Inventory(CM)'); if (!sh) return { error: 'No tab ' + (cfg.tab || 'Inventory(CM)') + ' in the stock sheet.' };
    var n = sh.getLastRow(), wd = sh.getLastColumn(); if (n < 2) return { stock: out };
    var v = sh.getRange(1, 1, n, wd).getDisplayValues(), hdr = v[0].map(function (x) { return String(x).trim().toUpperCase(); });
    for (var i = 1; i < n; i++) {
      var sz = String(v[i][0] || '').trim().toLowerCase().replace(/\s+/g, ''); if (!/^\d+(\.\d+)?x\d+(\.\d+)?$/.test(sz)) continue;
      for (var j = 1; j < wd; j++) if (AMZ_COL[hdr[j]]) out[sz + '-' + hdr[j]] = Math.max(0, Math.round(Number(String(v[i][j]).replace(/,/g, '')) || 0));
    }
    return { stock: out };
  } catch (e) { return { error: 'The app cannot open the stock sheet.' }; }
}
// sent to production / handed over: rows of the current mode only (trial rows while in Trial, real rows after)
function amzSent_(W) {
  var trial = amzTrial_(), since = Date.now() - 60 * 864e5;
  return rows_('Amazon sent').filter(function (r) { return r[0] && (String(r[8]) === 'yes') === trial && new Date(r[0]).getTime() > since && W.oidx[String(r[6])] != null; })
    .map(function (r) { return { t: iso_(r[0]), by: String(r[1]), order: String(r[2]), item: String(r[3]), sku: String(r[4]), qty: Number(r[5]) || 0, wo: String(r[6]), ship: String(r[7]) }; });
}
function amzHandRows_() {
  var trial = amzTrial_(), since = Date.now() - 4 * 864e5;
  return rows_('Amazon hand over').filter(function (r) { return r[0] && !r[8] && (String(r[6]) === 'yes') === trial && new Date(r[1]).getTime() > since; })
    .map(function (r) { return { id: String(r[0]), t: iso_(r[1]), by: String(r[2]), trk: String(r[3]), order: String(r[4]), day: String(r[5]), nets: String(r[7] || '') }; });
}
function amzPrintRows_() { // packing stickers printed in the last 4 days (version 29)
  var trial = amzTrial_(), since = Date.now() - 4 * 864e5;
  return rows_('Amazon printed').filter(function (r) { return r[0] && (String(r[6]) === 'yes') === trial && new Date(r[1]).getTime() > since; })
    .map(function (r) { return { id: String(r[0]), t: iso_(r[1]), by: String(r[2]), trk: String(r[3]), order: String(r[4]), auto: String(r[7] || '') }; });
}
function amzRead_(me) {
  if (!amzCan_(me)) return { ok: false, error: 'Amazon orders are not open for you.' };
  var cfg = amzCfg_(), W = woLoad_(), rep = {}, want = {};
  Object.keys(AMZ_REPORTS).forEach(function (k) { var R = AMZ_REPORTS[k]; rep[R.k] = { cols: TABS[R.tab], rows: rows_(R.tab).filter(function (r) { return r[0]; }).map(function (r) { return r.map(String); }) }; });
  rep.W.rows.concat(rep.U.rows).forEach(function (r) { want[r[0]] = 1; });
  var x = { ok: true, v: VERSION, mode: cfg.mode, owner: me.level === 'Owner', manage: amzManage_(me), admin: atLeast_(me.level, 'Admin'), trial: cfg.mode === 'trial',
    check: !!cfg.check, checkBy: cfg.checkBy || '', checkAt: cfg.checkAt || '', stockSet: !!cfg.stock.id, stockTab: cfg.stock.tab || '', state: amzStatus_(), reports: rep,
    custom: amzCustom_(want), sent: amzSent_(W), hand: amzHandRows_(), printed: amzPrintRows_(), at: new Date().toISOString() };
  if (x.manage) x.rights = cfg.rights;
  if (me.level === 'Owner') x.key = PropertiesService.getScriptProperties().getProperty('AMZ_KEY') || '';
  if (cfg.check) { var s = amzStock_(); x.stock = s.stock || null; x.stockErr = s.error || ''; }
  return x;
}
function amzAction_(me, body) {
  var a = String(body.action), cfg = amzCfg_(), t = new Date();
  if (a === 'amzset') { // the owner: who sees the page, and the office PC's feed key
    if (me.level !== 'Owner') return { ok: false, error: 'Only the owner can change this.' };
    var out = { ok: true, v: VERSION };
    if (body.mode != null) {
      if (AMZ_MODES.indexOf(body.mode) < 0) return { ok: false, error: 'Pick Trial, Managers or Everyone.' };
      if (body.mode !== 'trial' && cfg.mode === 'trial' && amzTrialCount_() > 0) return { ok: false, error: 'Delete the trial data first, so the team never sees trial work orders.' };
      if (body.mode !== cfg.mode) amzLog_(me.id, 'Amazon orders open to: ' + body.mode);
      cfg.mode = body.mode; amzPut_('AMZ_CFG', cfg);
    }
    if (body.newKey) { var k = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); PropertiesService.getScriptProperties().setProperty('AMZ_KEY', k); out.key = k; amzLog_(me.id, 'New office PC feed key'); }
    out.mode = cfg.mode;
    return out;
  }
  if (a === 'amzstock') { // an admin: the window stock sheet (cm sizes) until the window racks are live
    if (!atLeast_(me.level, 'Admin')) return { ok: false, error: 'Only an admin can set the stock sheet.' };
    var id = String(body.id || '').trim(), m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(id); if (m) id = m[1];
    if (id && !/^[A-Za-z0-9_-]{20,}$/.test(id)) return { ok: false, error: 'Paste the stock sheet link.' };
    cfg.stock = id ? { id: id, tab: String(body.tab || 'Inventory(CM)').trim().slice(0, 60) } : {};
    amzPut_('AMZ_CFG', cfg);
    if (id) { var sk = amzStock_(); if (sk.error) return { ok: false, error: sk.error }; return { ok: true, v: VERSION, sizes: Object.keys(sk.stock).length }; }
    return { ok: true, v: VERSION };
  }
  if (!amzCan_(me)) return { ok: false, error: 'Amazon orders are not open for you.' };
  if (a === 'amzrefresh') {
    var st = amzState_(); st.want = new Date(Math.max(t.getTime(), Math.max.apply(null, ['W', 'U', 'P'].map(function (k) { return st.got[k] ? new Date(st.got[k]).getTime() + 1 : 0; })))).toISOString();; st.wantBy = me.id; st.fail = null; amzPut_('AMZ_STATE', st); // the time is always after the data it asks to replace
    return { ok: true, v: VERSION, state: amzStatus_() };
  }
  if (a === 'amzload') return amzStore_(body.report, body.rows, me.id, 'file');
  if (a === 'amzcheck' || a === 'amzright') {
    if (!amzManage_(me)) return { ok: false, error: 'Only a manager can change this.' };
    if (a === 'amzcheck') { cfg.check = !!body.on; cfg.checkBy = workerName_(me.id); cfg.checkAt = t.toISOString(); amzPut_('AMZ_CFG', cfg); amzLog_(me.id, cfg.check ? 'Check stock' : 'Send all cm sizes to production'); return { ok: true, v: VERSION, check: cfg.check }; }
    var who = badge_(body.id); if (!findRow_('Workers', who)) return { ok: false, error: 'Unknown employee number ' + body.id + '.' };
    cfg.rights = cfg.rights.filter(function (x) { return x !== who; }); if (body.on) cfg.rights.push(who);
    amzPut_('AMZ_CFG', cfg); amzLog_(me.id, (body.on ? 'Gave' : 'Took back') + ' Amazon orders: ' + who);
    return { ok: true, v: VERSION, rights: cfg.rights };
  }
  if (a === 'amzsend') return amzSend_(me, body, t);
  if (a === 'amztrialdel') {
    if (me.level !== 'Owner') return { ok: false, error: 'Only the owner can delete trial data.' };
    return amzTrialDel_(me, t);
  }
  return { ok: false, error: 'Unknown action.' };
}
function amzTrialCount_() { var W = woLoad_(), n = W.o.filter(function (o) { return o[0] && woTrialO_(o); }).length; return n + rows_('Amazon sent').concat(rows_('Amazon hand over')).filter(function (r) { return r[0] && (String(r[8]) === 'yes' || String(r[6]) === 'yes'); }).length; }
function amzNextAw_() { // AW001, AW002 ... Amazon window work orders
  var W = woLoad_(), pr = PropertiesService.getScriptProperties(), no = Number(pr.getProperty('WO_SEQ_AW')) || 0;
  W.o.forEach(function (o) { var m = /^AW(\d+)$/.exec(String(o[0])); if (m) no = Math.max(no, Number(m[1])); });
  pr.setProperty('WO_SEQ_AW', String(++no));
  return 'AW' + pad_(no, 3);
}
// send the ticked window lines of the Unshipped report to production: body.lines = [{ order, item }]. One AW work order, one label per net,
// the same label as a custom window net (size, colour, ship date, velcro roll). Checked again here: in the latest report, a cm size,
// not a custom order, not sent before.
function amzSend_(me, body, t) {
  var W = woLoad_(), req = String(body.req || ''), trial = amzTrial_(), out = [], refused = [];
  if (req) { W.o.forEach(function (o) { if (String(o[12]) === req) { var x = woOrderOut_(o); x.nets = woNetsOut_(o[0]); out.push(x); } }); if (out.length) return { ok: true, v: VERSION, orders: out, refused: [], again: true }; }
  var lines = (body.lines || []).slice(0, 1000); if (!lines.length) return { ok: false, error: 'Tick the nets to send.' };
  var U = {}, ids = {}; amzRows_('Amazon unshipped').forEach(function (r) { U[r['order-id'] + '|' + r['order-item-id']] = r; ids[r['order-id']] = 1; });
  var cus = amzCustom_(ids), sent = {}; amzSent_(W).forEach(function (s) { sent[s.order + '|' + s.item] = s.wo; });
  var used = {}; W.o.forEach(function (o) { (cusSubs_(o) || []).forEach(function (c) { used[c.key] = Math.max(used[c.key] || 0, cusTop_(c)); }); });
  var subs = {}, order = [], nets = [], ls = {}, keys = [], rows = [], due = 0;
  lines.forEach(function (l) {
    var k = String(l.order || '') + '|' + String(l.item || ''), u = U[k], sk = u && amzSku_(u.sku), q = u ? Math.round(Number(u['quantity-to-ship'] || u['quantity-purchased']) || 0) : 0;
    if (!u) { refused.push({ order: l.order, why: 'Not in the latest Unshipped report. Refresh Amazon data.' }); return; }
    if (!sk) { refused.push({ order: l.order, why: u.sku + ' is not a window net.' }); return; }
    if (sk.feet) { refused.push({ order: l.order, why: u.sku + ' is a feet size: ready stock, not made here.' }); return; }
    if (sent[k]) { refused.push({ order: l.order, why: 'Already sent in ' + sent[k] + '.' }); return; }
    if (cus[u['order-id']]) { refused.push({ order: l.order, why: 'In the custom order sheet: send it from Custom size orders.' }); return; }
    if (q < 1) { refused.push({ order: l.order, why: 'Nothing left to ship.' }); return; }
    if (nets.length + q > WO_MAX) { refused.push({ order: l.order, why: 'One work order holds up to ' + WO_MAX + ' nets: send this one next time.' }); return; }
    var id = u['order-id'], key = id.replace(/\D/g, '');
    if (!/^\d{17}$/.test(key)) { refused.push({ order: id, why: 'Not an Amazon order number.' }); return; }
    var sb = subs[id];
    if (!sb) { sb = subs[id] = { src: '@amazon', amz: 1, id: id, key: key, off: used[key] || 0, n0: 0, rep: 0, ship: amzShip_(u['promise-date']), rows: [], st: '', items: [] }; order.push(id); }
    var net = 'CU-W-' + sk.h + 'x' + sk.w + '-CM-' + sk.col + '-' + sk.vel + '-C';
    if (!ls[net]) { ls[net] = { net: net, qty: 0, netName: '' }; keys.push(net); } ls[net].qty += q;
    for (var c = 0; c < q; c++) nets.push({ net: net, code: key + pad_(sb.off + (++sb.n0), 3), ref: id });
    sb.items.push(String(l.item)); used[key] = sb.off + sb.n0;
    var st = cusShipT_(sb.ship); if (st && (!due || st < due)) due = st;
    rows.push([t, me.id, id, String(l.item), u.sku, q, '', sb.ship, trial ? 'yes' : '', req]);
  });
  if (!order.length) return { ok: true, v: VERSION, orders: [], refused: refused };
  var code = amzNextAw_(), custom = { cw: 1, amz: 1, subs: order.map(function (id) { return subs[id]; }) };
  if (trial) custom.trial = 1;
  var row = woNew_({ lines: keys.map(function (k) { return ls[k]; }), qty: nets.length, purpose: 'Custom', ref: '', note: (trial ? 'TRIAL · ' : '') + 'Amazon windows · ' + order.length + ' order' + (order.length > 1 ? 's' : '') + ' · ' + nets.length + ' net' + (nets.length > 1 ? 's' : ''), due: due ? new Date(due).toISOString() : '' },
    t, me, req, { id: 'AW-', station: body.station || '', code: code, custom: custom, nets: nets });
  rows.forEach(function (r) { r[6] = code; });
  var S = sheet_('Amazon sent'), last = S.getLastRow(); ensureRows_(S, last + 1 + rows.length); txt_(S, 'Amazon sent', last + 1, rows.length); S.getRange(last + 1, 1, rows.length, rows[0].length).setValues(rows);
  amzLog_(me.id, (trial ? 'TRIAL ' : '') + code + ': ' + nets.length + ' window nets to production');
  var o = woOrderOut_(row); o.nets = woNetsOut_(code); out.push(o);
  return { ok: true, v: VERSION, orders: out, refused: refused };
}
// hand over at pickup: AMZHAND { trk, order } one parcel; AMZUNHAND { undoes } takes one back. Not in Trial: ready custom nets of that order are Shipped.
function amzEvent_(ev, me, station) {
  if (!amzCan_(me)) return 'Amazon orders are not open for you.';
  if (ev.type === 'AMZPRINT') { // a packing sticker was printed (version 29): kept so a later change of the order can be seen. Nothing else changes.
    if (findRow_('Amazon printed', ev.id)) return null;
    var pt = ev.t ? new Date(ev.t) : new Date(), ptrk = String(ev.trk || '').trim().slice(0, 60), pord = String(ev.order || '').trim().slice(0, 40); if (!ptrk) return 'Scan the parcel.';
    var P = sheet_('Amazon printed'), pl = P.getLastRow(); ensureRows_(P, pl + 1); txt_(P, 'Amazon printed', pl + 1, 1);
    P.getRange(pl + 1, 1, 1, 8).setValues([[ev.id, pt, me.id, ptrk, pord, day_(pt), amzTrial_() ? 'yes' : '', String(ev.auto || '').slice(0, 2000)]]);
    return null;
  }
  if (findRow_('Amazon hand over', ev.id)) return null; // saved twice: once is enough
  var t = ev.t ? new Date(ev.t) : new Date(), H = sheet_('Amazon hand over'), trial = amzTrial_(), W = woLoad_();
  ev.who = me.id;
  if (ev.type === 'AMZHAND') {
    var trk = String(ev.trk || '').trim().slice(0, 60), id = String(ev.order || '').trim().slice(0, 40); if (!trk && !id) return 'Scan the parcel.';
    var shipped = [];
    if (!trial && /^\d{3}-\d{7}-\d{7}$/.test(id)) {
      var key = id.replace(/-/g, ''), k = 0;
      W.r.forEach(function (r, i) {
        var c = String(r[0]); if (!r[0] || c.length !== key.length + 3 || c.indexOf(key) !== 0 || String(r[5]) !== 'ready') return;
        if (woTrialO_(W.o[W.oidx[r[1]]] || [])) return;
        if (!woOne_(ev, t, i, me.id, 'SHIP', { id: ev.id + '#' + (++k), station: station })) shipped.push(c);
      });
    }
    var hl = H.getLastRow(); ensureRows_(H, hl + 1); txt_(H, 'Amazon hand over', hl + 1, 1); // tracking numbers stay text
    H.getRange(hl + 1, 1, 1, 9).setValues([[ev.id, t, me.id, trk, id, day_(t), trial ? 'yes' : '', shipped.join(','), '']]);
    return null;
  }
  if (ev.type === 'AMZUNHAND') {
    var hr = findRow_('Amazon hand over', ev.undoes); if (!hr) return 'That hand over is not saved.';
    if (hr.values[8]) return null;
    String(hr.values[7] || '').split(',').filter(Boolean).forEach(function (c) {
      var i = W.idx[c]; if (i == null || String(W.r[i][5]) !== 'shipped') return;
      var r = W.r[i].slice(), before = W.r[i].slice(4); r[5] = 'ready'; r[6] = me.id; r[7] = t; woSet_(i, r);
      W.prod.push(prodRow_(ev, t, me.id, r, 6, 'Undo shipped', { id: ev.id + '#' + c, station: station, before: before, after: woState_(r) }));
      woOrderUpdate_(String(r[1]), t);
    });
    H.getRange(hr.row, 9).setValue(t);
    return null;
  }
  return 'Unknown Amazon scan.';
}
function amzTrialDel_(me, t) { // the owner: every trial work order, send and hand over goes (labels stop working)
  var W = woLoad_(), ids = W.o.filter(function (o) { return o[0] && woTrialO_(o); }).map(function (o) { return String(o[0]); });
  if (ids.length) { var why = woDelete_({ id: 'AMZDEL-' + t.getTime(), orders: ids, reason: 'Delete Amazon trial data', quiet: 1 }, me, t, ''); if (why) return { ok: false, error: why }; }
  WO_ = null;
  var S = rows_('Amazon sent').filter(function (r) { return r[0] && String(r[8]) !== 'yes'; }), H = rows_('Amazon hand over').filter(function (r) { return r[0] && String(r[6]) !== 'yes'; });
  rewrite_('Amazon sent', S, TABS['Amazon sent'].length); rewrite_('Amazon hand over', H, TABS['Amazon hand over'].length);
  rewrite_('Amazon printed', rows_('Amazon printed').filter(function (r) { return r[0] && String(r[6]) !== 'yes'; }), TABS['Amazon printed'].length);
  if (!woLoad_().o.some(function (o) { return /^AW\d+$/.test(String(o[0])); })) PropertiesService.getScriptProperties().setProperty('WO_SEQ_AW', '0');
  amzLog_(me.id, 'Deleted trial data: ' + ids.length + ' work orders');
  return { ok: true, v: VERSION, orders: ids.length };
}

// ---- version 25: the Fix pop-up. The sheet differs from what was sent, but Production does not say Change. ----
function cusSig_(d) { return JSON.stringify([(d.changed || []).map(function (x) { return x.code + '>' + cusSame_(x.now); }), (d.added || []).map(cusSame_), d.ship ? String(d.ship.now) : '']); }
function cusProdCell_(o, word) { // write a word into the Production column of the order's first row (Change)
  var cfg = cusCfg_(), ss = SpreadsheetApp.openById(cfg.id), sh = ss.getSheetByName(o.tab); if (!sh) return 'No tab called ' + o.tab + '.';
  var wd = sh.getLastColumn(), cols = cusCols_(sh.getRange(1, 1, 1, wd).getDisplayValues()[0]); if (cols.prod < 0) return 'No Production column in ' + o.tab + '.';
  if (cusKey_(sh.getRange(o.row, cols.id + 1).getDisplayValues()[0][0]).id !== o.id) return 'The rows of the order sheet moved. Check the order sheet again.';
  sh.getRange(o.row, cols.prod + 1).setValue(word);
  if (SpreadsheetApp.flush) SpreadsheetApp.flush();
  return null;
}
// body: tab, row, id, act (change | mistake | repl), recut (yes | no, for started nets whose size changed), reason, note
function cusFix_(me, body) {
  if (!canFix_(me)) return { ok: false, error: 'Only a manager, or someone a manager gave Fix rights, can fix a changed order.' };
  var act = String(body.act || ''), why = String(body.reason || '').trim().slice(0, 80), note = String(body.note || '').trim().slice(0, 200), t = new Date();
  if (['change', 'mistake', 'repl'].indexOf(act) < 0) return { ok: false, error: 'Pick Real change, Sheet mistake or Replacement.' };
  if (!why) return { ok: false, error: 'Say why.' };
  var full = why + (note ? ' · ' + note : ''), who = workerName_(me.id);
  var x = cusScan_(); if (x.error) return { ok: false, error: x.error };
  var o = x.orders.filter(function (a) { return a.tab === body.tab && a.row === Number(body.row) && a.id === body.id && a.change && a.change.ask; })[0];
  if (!o) return { ok: false, error: 'This order does not need a fix any more, or the sheet changed again. Check the order sheet again.' };
  var d = o.change;
  if (act !== 'change') { // the sent nets carry on as they are: remember this sheet state so it is not flagged again
    var W = woLoad_(), oi = W.oidx[d.cw]; if (oi == null) return { ok: false, error: d.cw + ' not found.' };
    var row = W.o[oi], c0 = cusOf_(row), was = cusSentOf_(W, o.tab, o.id, o.row), sb = c0 && c0.subs ? c0.subs.filter(function (a) { return was && a.key === was.sub.key && a.off === was.sub.off; })[0] : null;
    if (!sb) return { ok: false, error: 'Check the order sheet again.' };
    sb.keep = { sig: cusSig_(d), act: act, why: full, by: me.id, at: t.toISOString() };
    var when = Utilities.formatDate(t, Session.getScriptTimeZone(), 'dd MMM HH:mm');
    var txt = (act === 'mistake' ? 'Sheet mistake · ' + d.cw + ' carries on as sent · please fix this row' : 'Replacement · ' + d.cw + ' carries on as sent') + ' · ' + when;
    sb.st = txt; row[20] = JSON.stringify(c0); W.odirty[oi] = 1;
    (WO_.cus = WO_.cus || []).push({ c: sb, text: txt });
    var say = (act === 'mistake' ? 'Fix ' + o.id + ': sheet mistake, ' : 'Fix ' + o.id + ': replacement, ') + d.cw + ' carries on as sent · reason: ' + full;
    W.prod.push(['FIX-' + d.cw + '-' + sb.key + '-' + t.getTime(), t, me.id, who, d.cw, '', row[1], '', say.slice(0, 480), '', '', full, '', me.id, body.station || '', '', '', '']);
    sheet_('Scans').appendRow(['FIX-' + d.cw + '-' + sb.key + '-' + t.getTime(), t, 'CUSFIX', me.id, who, d.cw, '', '', 0, '', '', say.slice(0, 480), body.station || '', full]);
    return { ok: true, v: VERSION, act: act };
  }
  var err = cusProdCell_(o, 'Change'); if (err) return { ok: false, error: err };
  var r = cusChange_(me, body);
  if (!r.ok) return r;
  // a net that was already started and changed: recut it (keeps its step), or make it again and keep the old net as a left-over
  var W2 = woLoad_(), back = [], kept = [], recount = false;
  (r.changed || []).forEach(function (c) {
    var j = W2.idx[c.code]; if (j == null) return;
    var rw = W2.r[j].slice(), started = (Number(rw[4]) || 0) > 0 || String(rw[5]) !== 'wait', a = cusNet_(c.was), b = cusNet_(c.now);
    if (!started || String(rw[5]) === 'shipped') return;
    var sizeOnly = a && b && a.door === b.door && a.col === b.col && a.unit === b.unit;
    if (sizeOnly && String(body.recut) === 'yes') return; // production recuts the same net
    var before = rw.slice(4); if (['ready', 'closed', 'rejected'].indexOf(String(rw[5])) >= 0) recount = true;
    for (var k = 0; k < 5; k++) rw[12 + k] = '';
    rw[4] = 0; rw[5] = 'wait'; rw[10] = ''; rw[6] = me.id; rw[7] = t; rw[17] = 'Changed CH' + r.ch + ': make again';
    woSet_(j, rw);
    W2.prod.push(prodRow_({ id: 'FIXB-' + c.code }, t, me.id, rw, 0, 'Fix: back to Cutting (changed CH' + r.ch + ')', { station: body.station || '', before: before, after: woState_(rw) }));
    back.push(c.code);
    var ln = loEvent_({ id: 'FIXL-' + c.code, act: 'keep', net: c.was, from: o.id, code: c.code, place: '', note: 'Changed CH' + r.ch }, me, t, body.station || '');
    if (!ln) kept.push(c.code);
  });
  if (recount) woOrderUpdate_(d.cw, t); // only counts change it (a recount would put the App status back to In production)
  var say2 = 'Fix ' + o.id + ': real change, Change written in the order sheet, CH' + r.ch + (back.length ? ', ' + back.length + ' net' + (back.length > 1 ? 's' : '') + ' back to Cutting (old net kept as a left-over)' : '') + ' · reason: ' + full;
  sheet_('Scans').appendRow(['FIX-' + d.cw + '-' + t.getTime(), t, 'CUSFIX', me.id, who, d.cw, '', '', r.codes.length, '', '', say2.slice(0, 480), body.station || '', full]);
  if (back.length) { woFlush_(); var W3 = woLoad_(); r.order = woOrderOut_(W3.o[W3.oidx[d.cw]]); r.order.nets = woNetsOut_(d.cw); }
  r.back = back; r.kept = kept; r.act = act;
  return r;
}

// ---------- version 26: window racks switch, feedback, usage ----------
var WIN_MODES = ['Off', 'Managers', 'Everyone'];
function winMode_() { var m = PropertiesService.getScriptProperties().getProperty('WIN_RACKS') || 'Off'; return WIN_MODES.indexOf(m) >= 0 ? m : 'Off'; }
function winCan_(me) { var m = winMode_(); return me.level === 'Owner' || m === 'Everyone' || (m === 'Managers' && atLeast_(me.level, 'Manager')); }
function winSet_(me, body) {
  if (me.level !== 'Owner') return { ok: false, error: 'Only the owner can open the window racks.' };
  var m = String(body.mode || '');
  if (WIN_MODES.indexOf(m) < 0) return { ok: false, error: 'Window racks: Off, Managers or Everyone.' };
  PropertiesService.getScriptProperties().setProperty('WIN_RACKS', m);
  return { ok: true, win: m };
}
var FB_KINDS = ['Idea', 'Problem', 'Question', 'Other'], FB_STATES = ['New', 'Planned', 'Done', 'Not doing'];
function fbAdd_(ev, me) {
  var text = String(ev.text || '').trim().slice(0, 2000);
  if (!text) return 'Type what you want to tell us.';
  if (findRow_('Feedback', ev.id)) return null; // sent twice (offline phone): keep one
  var kind = FB_KINDS.indexOf(ev.kind) >= 0 ? ev.kind : 'Other';
  sheet_('Feedback').appendRow([ev.id, ev.t ? new Date(ev.t) : new Date(), me.id, me.level, String(ev.page || '').slice(0, 40), kind, text, String(ev.app || '').slice(0, 12), 'New', '', '', '']);
  return null;
}
function fbRow_(r) { return { id: String(r[0]), t: iso_(r[1]), who: String(r[2]), page: String(r[4]), kind: String(r[5]), text: String(r[6]), app: String(r[7]), status: String(r[8] || 'New'), at: iso_(r[9]), by: String(r[10]), reply: String(r[11]) }; }
function fbRead_(me) { // managers see everything, everyone else only what they sent
  var mgr = atLeast_(me.level, 'Manager');
  var list = rows_('Feedback').filter(function (r) { return r[0] && (mgr || String(r[2]) === me.id); }).map(fbRow_).reverse().slice(0, 500);
  return { ok: true, v: VERSION, all: mgr, list: list };
}
function fbNew_() { return rows_('Feedback').filter(function (r) { return r[0] && String(r[8] || 'New') === 'New'; }).length; }
function fbStatus_(me, body) {
  if (!atLeast_(me.level, 'Manager')) return { ok: false, error: 'Only a manager can change feedback.' };
  var f = findRow_('Feedback', body.id);
  if (!f) return { ok: false, error: 'That feedback was not found.' };
  if (FB_STATES.indexOf(body.status) < 0) return { ok: false, error: 'Status: New, Planned, Done or Not doing.' };
  sheet_('Feedback').getRange(f.row, 9, 1, 4).setValues([[body.status, new Date(), me.id, String(body.reply == null ? f.values[11] : body.reply).slice(0, 500)]]);
  return { ok: true };
}
// USAGE: { id, day: 'yyyy-MM-dd', counts: { 'page:stock': 3, 'act:IN': 5, 'no:Not enough': 1 } } from one phone; adds to that person's day
function usageAdd_(ev, me) {
  var cache = CacheService.getScriptCache(), ck = 'U' + ev.id;
  if (cache.get(ck)) return null; // sent twice: count once
  var day = /^\d{4}-\d{2}-\d{2}$/.test(String(ev.day || '')) ? String(ev.day) : day_(new Date()), c = ev.counts || {}, keys = Object.keys(c).slice(0, 200);
  if (!keys.length) return null;
  var sh = sheet_('Usage daily'), r = rows_('Usage daily'), at = {}, now = new Date(), add = [];
  for (var i = r.length - 1; i >= 0 && i >= r.length - 5000; i--) { var k = (r[i][0] && typeof r[i][0].getTime === 'function' ? day_(r[i][0]) : String(r[i][0])) + '|' + r[i][1] + '|' + r[i][3]; if (at[k] == null) at[k] = i; }
  keys.forEach(function (w) {
    var n = Math.max(0, Math.min(10000, Math.round(Number(c[w]) || 0))), what = String(w).slice(0, 80); if (!n) return;
    var k = day + '|' + me.id + '|' + what;
    if (at[k] != null) { var row = at[k] + 2; sh.getRange(row, 5, 1, 2).setValues([[(Number(r[at[k]][4]) || 0) + n, now]]); r[at[k]][4] = (Number(r[at[k]][4]) || 0) + n; }
    else add.push([day, me.id, me.level, what, n, now]);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 6).setValues(add);
  cache.put(ck, '1', 21600);
  return null;
}
function usageRead_(me, days) { // Owner and admins: the last days, one row per day + person + what
  if (!atLeast_(me.level, 'Admin')) return { ok: false, error: 'Only the owner or an admin can see how the app is used.' };
  var from = day_(new Date(Date.now() - Math.min(days, 92) * 86400000));
  var list = rows_('Usage daily').map(function (r) { return { day: r[0] && typeof r[0].getTime === 'function' ? day_(r[0]) : String(r[0]).replace(/^'/, ''), who: String(r[1]), level: String(r[2]), what: String(r[3]), n: Number(r[4]) || 0 }; })
    .filter(function (x) { return x.day >= from && x.what; });
  return { ok: true, v: VERSION, from: from, list: list };
}
