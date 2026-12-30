// ArmorX office sheet. Everyone signs in with their employee number and their own PIN (kept, hashed, in the
// Workers tab of the sheet). The sheet script checks the sign-in on every read and write, so this public link
// shows nothing without it. No PIN, password or key is stored in this code.
var ARMORX_SHEET = { url: 'https://script.google.com/macros/s/AKfycbzqgIpFXyYFOn4t5Pquha2u15oRcCB0bfSFbx0Iy2UJpM2oXX32DMyGtihxMTZvzgJeFw/exec', key: '' };
/* ArmorX Inventory — demo build.
   One batch label travels through every step. The USB scanner types the code and presses Enter,
   so every scan arrives in the Scan station text box like keyboard input.
   Data is kept in this browser (localStorage). A shared database comes in the next phase. */
(function () {
  'use strict';
  // Window racks (owner 19 Dec 2026, plan v3): window and exhaust nets are more nets in the same lists. Every net has a type
  // (Door, Window, Exhaust). Doors keep their ids (DN-...); windows and exhaust are WN-<small>x<big>-<colour> (feet: WN-3x4FT-BK).
  (window.DOORNETS || []).forEach(function (n) { n.type = n.type || 'Door'; });
  var NETS = (window.DOORNETS || []).concat(window.WINDOWNETS || []);
  var BOXES = Object.assign({}, window.BOXES || {}, window.WINDOW_BOXES || {}), BY_ID = {};
  NETS.forEach(function (n) { BY_ID[n.id] = n; });
  var RETURNS = {}; (window.RETURN_BOXES || []).forEach(function (c) { RETURNS[c] = true; }); // R5 of every window column: kept empty for returns
  var WIN_INSIDE = window.WINDOW_INSIDE || [], WIN_SIDES = window.WINDOW_SIDES || [], DOOR_SIDES = window.SIDES || [];
  var ALL_SIDES = WIN_INSIDE.concat(DOOR_SIDES, WIN_SIDES.filter(function (s) { return WIN_INSIDE.indexOf(s) < 0; })); // walking order: inside room, then A to N
  var SIDE_RNG = Object.assign({}, window.SIDE_RANGES || {}, window.WINDOW_SIDE_RANGES || {});
  function isWin(n) { return !!n && n.type !== 'Door'; }
  function sideType(s) { return WIN_INSIDE.indexOf(s) >= 0 ? 'Exhaust' : WIN_SIDES.indexOf(s) >= 0 ? 'Window' : 'Door'; }
  // a window size "90x120" / "3x4 ft" -> numbers for the size order: small number first, feet x 30 = cm, feet just after their cm twin
  function winRank(size) { var m = /^([\d.]+)x([\d.]+)( ft)?$/.exec(size || ''); if (!m) return null; var k = m[3] ? 30 : 1; return [Number(m[1]) * k, Number(m[2]) * k, m[3] ? 1 : 0]; }
  function rankCmp(a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; }
  var WIN_SIZE_SIDE = NETS.filter(function (n) { return isWin(n) && !n.topOnly; }).map(function (n) { return { r: winRank(n.size), side: n.pick.slice(0, 2) }; }).sort(function (a, b) { return rankCmp(a.r, b.r); });
  function winSideFor(size) { // the side whose size range covers this size (its top of the racks holds it when it is not on the racks)
    var r = winRank(size), side = WIN_SIDE_SIZE0(); if (!r) return side;
    WIN_SIZE_SIDE.forEach(function (x) { if (rankCmp(x.r, r) <= 0) side = x.side; });
    return side;
  }
  function WIN_SIDE_SIZE0() { return WIN_SIZE_SIDE.length ? WIN_SIZE_SIDE[0].side : ''; }
  var WIN_COL = { BK: 'Black', GR: 'Grey', CR: 'Cream', WH: 'White', YW: 'Yellow' }, WIN_CODE = { Black: 'BK', Grey: 'GR', Cream: 'CR', White: 'WH', Yellow: 'YW' };
  var WIN_COLORS = ['Black', 'Grey', 'Cream', 'White'];
  function winSizeText(a, b, feet) { var lo = Math.min(a, b), hi = Math.max(a, b); return lo + 'x' + hi + (feet ? ' ft' : ''); }
  // a size as the team says it (owner 23 Dec 2026): exactly as the Amazon SKU writes it (MQ-3x2.5-BK = 3x2.5 ft, MQ-30x35-BK = 30x35).
  // The app's own key stays small number first (ids, search, size order); only the screens and labels use this.
  var WIN_SKU = window.WINDOW_SKU_SIZES || {};
  function szText(s) { return WIN_SKU[s] || s; }
  function rngOf(side) { return (SIDE_RNG[side] || ['', '']).map(szText); } // a rack side's size range, as shown
  function winId(size, color) { return 'WN-' + size.replace(' ft', 'FT') + '-' + WIN_CODE[color]; }
  // a window size that is not on the racks (made to order): its nets live only on top of the racks, above the side that covers the size.
  // Made the first time one is stocked (or seen in the sheet), so any real size still works without listing 500 sizes.
  function winNet(id) {
    if (BY_ID[id]) return BY_ID[id];
    var m = /^WN-([\d.]+)x([\d.]+)(FT)?-(BK|GR|CR|WH|YW)$/.exec(String(id || '')); if (!m) return null;
    var size = winSizeText(Number(m[1]), Number(m[2]), !!m[3]); if (winId(size, WIN_COL[m[4]]) !== id || m[4] === 'YW' || (window.WINDOW_TOP_SIZES || []).indexOf(size) < 0) return null; // only real window sizes
    var side = winSideFor(size), n = { id: id, size: size, color: WIN_COL[m[4]], type: 'Window', feet: !!m[3], perDay: 0, kind: 'own', band: 'win', pick: 'TOP', backups: [], home: 'Top above ' + side, cap: 0, refillAt: 0, topOnly: true, side: side, offRack: true };
    NETS.push(n); BY_ID[id] = n; return n;
  }
  // a window or exhaust net from numbers and a colour (pick list and work order lines): feet when both sides are under 11, as the SKU master
  function winFrom(a, b, feet, color) {
    a = Number(a); b = Number(b); if (!(a > 0 && b > 0) || !color) return null;
    if (feet == null) feet = a < 11 && b < 11;
    var id = winId(winSizeText(a, b, feet), color); return BY_ID[id] || winNet(id);
  }
  var WIN_WORD = { BLACK: 'Black', BK: 'Black', GREY: 'Grey', GRAY: 'Grey', GR: 'Grey', CREAM: 'Cream', CR: 'Cream', WHITE: 'White', WH: 'White', YELLOW: 'Yellow', YW: 'Yellow' };
  function winVelcro(n) { var m = /^([\d.]+)x([\d.]+)( ft)?$/.exec(n.size || ''); if (!m) return ''; var k = m[3] ? 30.48 : 1; return String(Math.round(((Number(m[1]) + Number(m[2])) * k * 2 + 13) * 10)); } // velcro roll in mm, as the custom windows: ((H+W) x 2 + 13) x 10
  function seeNets(ids) { (ids || []).forEach(function (id) { if (!BY_ID[id] && /^WN-/.test(String(id))) winNet(id); }); }
  function topWhere(n) { return isWin(n) ? 'top above ' + (n.side || (n.pick || '').slice(0, 2)) : 'top of the racks'; } // where on top a net sits
  var FLOOR2 = 'TOP'; // extra stock on top of the racks (above R5), refills the boxes. Old '2F' labels still scan as TOP.
  var TOP_BOX = 25; // owner 22 Nov 2026: stock on top sits in full boxes of 25, plus part boxes; no limit on how many
  // Top of the racks (owner 22 Nov 2026, Code.gs v10): the TOP number is all nets on top; part boxes are kept by their counts
  // (e.g. [22, 14]). Full boxes = (nets on top - part boxes) / 25. A number left over (an older count) shows as one more part box.
  function fitParts(p, q) { p = (p || []).map(function (x) { return Math.round(Number(x) || 0); }).filter(function (x) { return x > 0; }); var s = sum(p); while (s > q && p.length) s -= p.pop(); return p; }
  function sum(a) { return (a || []).reduce(function (x, y) { return x + (Number(y) || 0); }, 0); }
  // box: nets in a full box on top (doors 25). Windows have no box size (owner 19 Dec 2026): every box on top is kept by its count.
  function topSplit(q, parts, box) {
    box = box === undefined ? TOP_BOX : box;
    q = Math.max(0, Number(q) || 0); var p = fitParts(parts, q), rest = q - sum(p), full = box ? Math.floor(rest / box) : 0, left = rest - full * (box || 0);
    return { full: full, parts: left ? p.concat([left]) : p, kept: p, q: q, box: box };
  }
  function topText(t, short) { // "18 full boxes + 1 part box (22) = 472"; windows: "3 boxes (18, 20, 17) = 55"
    var bits = [];
    if (t.box === 0) return t.parts.length ? (t.parts.length === 1 ? '1 box (' + t.parts[0] + ')' : t.parts.length + ' boxes (' + t.parts.join(', ') + ')') + (short ? '' : ' = ' + t.q) : '0';
    if (t.full) bits.push(t.full + ' full box' + (t.full > 1 ? 'es' : ''));
    if (t.parts.length) bits.push(t.parts.length === 1 ? '1 part box (' + t.parts[0] + ')' : t.parts.length + ' part boxes (' + t.parts.join(', ') + ')');
    return bits.length ? bits.join(' + ') + (short ? '' : ' = ' + t.q) : '0';
  }
  // 11 Nov 2026 (owner): no R6 boxes for now. Extra stock sits on top of the racks (TOP) with no fixed places, so a pick box
  // without a backup refills straight from TOP. 22 Nov 2026 (layout v8): racks A-D in one size order, one colour per box,
  // 210x100 keeps backups on R2 and R4 (AR C1-C3). data/doornets.js has no R6 boxes any more; USE_R6 only matters if they come back.
  var USE_R6 = false;
  if (!USE_R6) {
    Object.keys(BOXES).forEach(function (c) { if (/-R6$/.test(c)) delete BOXES[c]; });
    NETS.forEach(function (n) {
      n.backups = (n.backups || []).filter(function (c) { return BOXES[c]; });
      n.home = 'Pick ' + n.pick + (n.backups.length ? ' · backup ' + n.backups.join(', ') : '');
      n.cap = [n.pick].concat(n.backups).reduce(function (a, c) { var b = BOXES[c]; return a + (b ? (b.mix ? b.mix[n.id] : b.cap) : 0); }, 0);
    });
  }
  function netsAt(code) { var b = BOXES[code]; return b ? b.nets.map(function (id) { return BY_ID[id]; }) : []; }
  function homeOf(n) { return n.pick === FLOOR2 ? [] : [n.pick].concat(n.backups || []); } // a top-only net (Yellow exhaust, a window size not on the racks) has no box
  function sideOrder(a, b) { var sides = ALL_SIDES; var x = a.match(/^(\w\w)-C(\d)-R(\d)$/), y = b.match(/^(\w\w)-C(\d)-R(\d)$/); if (!x || !y) return a < b ? -1 : 1; return sides.indexOf(x[1]) - sides.indexOf(y[1]) || x[2] - y[2] || y[3] - x[3]; }
  var STAGES = ['Label printed', 'Cutting', 'Stitching · base', 'Stitching · sides', 'Final finishing', 'Packing', 'On rack'];
  var SHORT = ['Label', 'Cut', 'Base', 'Sides', 'Finish', 'Pack', 'Rack'];
  var COLORS = ['Black', 'Brown', 'Grey', 'Cream', 'White', 'Yellow']; // sort order: doors Black, Brown, Grey; windows Black, Grey, Cream, White (rows R3, R4, R2, R1), Yellow on top
  var DOOR_COLORS = ['Black', 'Brown', 'Grey'];
  var KEY = 'armorx-inv-v1';
  var TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  // ---------- state ----------
  function blank() {
    return { seq: 0, batches: {}, stock: {}, log: [], workers: [
      { id: 'EMP-01', name: 'Worker 1', role: 'Cutting' },
      { id: 'EMP-02', name: 'Worker 2', role: 'Stitching · base' },
      { id: 'EMP-03', name: 'Worker 3', role: 'Stitching · sides' },
      { id: 'EMP-04', name: 'Worker 4', role: 'Final finishing' },
      { id: 'EMP-05', name: 'Worker 5', role: 'Packing' },
      { id: 'EMP-06', name: 'Worker 6', role: 'Racks & dispatch' }
    ], settings: { batchSize: '50x25' }, boxes: {}, counts: {}, shelf: {}, demo: false };
  }
  var S;
  function load() {
    try { var raw = localStorage.getItem(KEY); S = raw ? JSON.parse(raw) : null; } catch (e) { S = null; }
    if (!S) { S = blank(); seedDemo(); }
    if (!S.boxes || S.layout !== window.LAYOUT_VERSION) { S.boxes = {}; S.layout = window.LAYOUT_VERSION; }
    S.counts = S.counts || {}; // box count (opening count): 'BOX|NET' -> { box, net, qty, at, by }
    S.shelf = S.shelf || {}; // put away: how many went in each box (or TOP), 'BOX|NET' -> { box, net, qty, at, by }. Already in stock.
    seeAll();
  }
  function seeAll() { // window sizes not on the racks that the stock already holds get their net (kept on top of the racks)
    seeNets(Object.keys(S.stock || {})); seeNets(Object.keys(S.shelf || {}).map(function (k) { return S.shelf[k].net; })); seeNets(Object.keys(S.counts || {}).map(function (k) { return S.counts[k].net; }));
    seeNets((S.log || []).map(function (e) { return e.net; }));
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function onHand(id) { return S.stock[id] || 0; }
  function now() { return new Date().toISOString(); }
  function fmtT(iso) { var d = new Date(iso); return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); }
  function isToday(iso) { var d = new Date(iso), t = new Date(); return d.toDateString() === t.toDateString(); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function worker(id) { return S.workers.filter(function (w) { return w.id === id; })[0]; }
  function wname(id) { var w = worker(id); return w ? w.name : (id || '—'); }
  function status(n) { var q = onHand(n.id); return q <= 0 ? 'out' : (q <= n.refillAt ? 'low' : 'ok'); }
  var noSync = false;
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function isUndone(e) { return !!(e && (e.undone || / · UNDONE/.test(e.note || ''))); }
  function addLog(e) {
    e.id = e.id || newId(); e.t = e.t || now(); S.log.unshift(e); if (S.log.length > 5000) S.log.length = 5000;
    queue(Object.assign({}, e));
    return e;
  }
  function queue(ev) {
    if (noSync || !sheetOn()) return;
    ev.id = ev.id || newId();
    ev.t = ev.t || now();
    if (ev.net && BY_ID[ev.net]) ev.netName = netLabel(BY_ID[ev.net]);
    ev._t = S.auth ? S.auth.t : ''; // sent with the sign-in of the person who scanned it, even if the phone changes hands
    S.queue = S.queue || []; S.queue.push(ev); save(); setTimeout(flush, 50);
    if (ev.type !== 'USAGE' && ev.type !== 'FEEDBACK') use('act:' + ev.type + (ev.net && /^WN-/.test(ev.net) ? ' window' : ''));
  }
  // How the app is used (owner 19 Dec 2026, Code.gs v26): page opens, main actions and refusals, counted on the phone per day
  // and sent now and then as one USAGE event (saved offline like any scan). Numbers only: no text people typed.
  var USE_V = 26;
  function useDay() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function use(k) {
    if (!S || !signedIn()) return;
    var u = S.use = S.use && S.use.c ? S.use : { day: useDay(), c: {}, n: 0, at: Date.now() };
    if (u.day !== useDay()) { useSend(true); u = S.use; }
    k = String(k).slice(0, 80); u.c[k] = (u.c[k] || 0) + 1; u.n++;
    if (u.n >= 40 || Date.now() - u.at > 10 * 60000) useSend(true);
  }
  function useSend(force) {
    var u = S.use; if (!u || !u.n || (!force && Date.now() - u.at < 10 * 60000)) return;
    S.use = { day: useDay(), c: {}, n: 0, at: Date.now() };
    if (sheetOn() && (S.sheetV || 0) >= USE_V) queue({ type: 'USAGE', day: u.day, counts: u.c });
  }
  function netLabel(n) { return szText(n.size) + ' ' + n.color; }
  function newBatch(id, qty, by, t) {
    S.seq += 1;
    var wo = 'WO-' + String(S.seq).padStart(4, '0');
    S.batches[wo] = { id: wo, net: id, qty: qty, good: qty, stage: 0, created: t || now(), by: by || 'Manager', history: [{ stage: 0, by: by || 'Manager', qty: qty, rej: 0, t: t || now() }], loc: null };
    addLog({ t: t, type: 'BATCH', who: by || 'Manager', wo: wo, net: id, qty: qty, note: 'Label printed' });
    return S.batches[wo];
  }

  // ---------- demo data ----------
  function seedDemo() {
    noSync = true;
    var names = ['Ramesh', 'Sunita', 'Imran', 'Pooja', 'Arjun', 'Vikas'];
    S.workers.forEach(function (w, i) { w.name = names[i] + ' (sample)'; });
    var h = 7;
    function rnd() { h = (h * 9301 + 49297) % 233280; return h / 233280; }
    NETS.forEach(function (n) {
      var r = rnd();
      S.stock[n.id] = r < 0.06 ? 0 : (r < 0.2 ? Math.max(1, Math.round(n.refillAt * rnd())) : Math.round(n.cap * (0.35 + 0.6 * rnd())));
    });
    var base = Date.now() - 1000 * 60 * 60 * 26;
    var plan = [['DN-210x100-BK', 100, 6], ['DN-210x100-GR', 100, 5], ['DN-200x100-BK', 60, 4], ['DN-250x150-GR', 60, 3], ['DN-210x95-BR', 60, 2], ['DN-205x90-GR', 40, 1], ['DN-210x100-BR', 100, 0]];
    plan.forEach(function (p, i) {
      var t0 = base + i * 1000 * 60 * 40;
      var b = newBatch(p[0], p[1], 'Manager', new Date(t0).toISOString());
      for (var s = 1; s <= Math.min(p[2], 5); s++) {
        var rej = (s === 2 && i % 2 === 0) ? 2 : 0;
        b.good -= rej; b.stage = s;
        var t = new Date(t0 + s * 1000 * 60 * 75).toISOString();
        b.history.push({ stage: s, by: S.workers[s - 1].id, qty: b.good, rej: rej, t: t });
        addLog({ t: t, type: 'STAGE', who: S.workers[s - 1].id, wo: b.id, net: b.net, qty: b.good, note: STAGES[s] + (rej ? ' · ' + rej + ' rejected' : '') });
      }
      if (p[2] === 6) {
        var n = BY_ID[b.net], t6 = new Date(t0 + 7 * 1000 * 60 * 75).toISOString();
        b.stage = 6; b.loc = FLOOR2; S.stock[b.net] = onHand(b.net) + b.good;
        b.history.push({ stage: 6, by: 'EMP-06', qty: b.good, rej: 0, t: t6, loc: b.loc });
        addLog({ t: t6, type: 'IN', who: 'EMP-06', wo: b.id, net: b.net, qty: b.good, loc: b.loc, note: 'Rack-in' });
      }
    });
    [['DN-210x100-GR', 6, 'OUT'], ['DN-205x100-BR', 2, 'OUT'], ['DN-210x100-BK', 40, 'FBA'], ['DN-200x90-GR', 1, 'RETURN']].forEach(function (o, i) {
      var n = BY_ID[o[0]]; if (!n) return;
      var q = o[2] === 'RETURN' ? o[1] : -o[1];
      S.stock[n.id] = Math.max(0, onHand(n.id) + q);
      addLog({ t: new Date(Date.now() - (i + 1) * 1000 * 60 * 23).toISOString(), type: o[2], who: 'EMP-06', net: n.id, qty: o[1], loc: n.pick, note: o[2] === 'FBA' ? 'FBA shipment' : (o[2] === 'OUT' ? 'Order pick' : 'Customer return · good') });
    });
    S.log.sort(function (a, b) { return a.t < b.t ? 1 : -1; });
    S.demo = true; noSync = false; save();
  }

  // ---------- helpers: barcode, toast, beep ----------
  // Barcodes for the thermal printer (best practice for 1D Code 128 scanners):
  // - drawn as vector bars, never a barcode font and never stretched to fit (stretching gives uneven bars that scanners reject)
  // - every bar is a whole number of printer dots: 1 module = 0.254 mm = 2 dots at 203 dpi, 3 dots at 300 dpi
  // - quiet zone of at least 10 modules (2.5 mm) of white on both sides, bars as tall as the label allows, pure black
  var MODULE_MM = 0.254, QUIET = 10, MAX_MM = 47;
  function barcode(svg, code, opts, cssH) {
    if (!svg) return;
    try {
      window.JsBarcode(svg, code, { format: 'CODE128', displayValue: false, margin: 0, height: 100, width: 1, lineColor: '#000', background: '#fff' });
      var modules = parseFloat(svg.getAttribute('width')) || 100, mm = MODULE_MM;
      while ((modules + 2 * QUIET) * mm > MAX_MM && mm > 0.191) mm -= 0.0635; // very long codes only: step down whole dots
      svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges');
      svg.style.width = (modules * mm).toFixed(3) + 'mm'; svg.style.height = cssH || '10mm';
      svg.style.margin = '0 auto'; svg.style.padding = '0 ' + (QUIET * mm).toFixed(2) + 'mm'; svg.style.boxSizing = 'content-box'; svg.style.maxWidth = 'none';
    } catch (e) { svg.outerHTML = '<div class="mono small">' + esc(code) + ' (barcode library not loaded)</div>'; }
  }
  var toastT;
  function toast(msg) {
    var el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); el.onclick = function () { el.hidden = true; }; document.body.appendChild(el); }
    el.textContent = msg; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, 3200);
  }
  var actx;
  function beep(ok) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = ok ? 1250 : 220; o.type = ok ? 'sine' : 'square';
      g.gain.value = 0.08; o.connect(g); g.connect(actx.destination); o.start();
      o.stop(actx.currentTime + (ok ? 0.09 : 0.35));
    } catch (e) {}
  }

  // ---------- label builders ----------
  // shelf label (owner 22 Nov 2026): the net's size and colour in big bold letters, the box code small underneath.
  // The same label goes on the shelf and on the front of the box. The barcode is the box code, so scanning still finds the box.
  function boxLabel(code) {
    var bx = BOXES[code], list = netsAt(code), n = list[0], el = document.createElement('div'), bin = bx && bx.kind === 'bin', bk = bx && bx.role === 'backup';
    el.className = 'lbl lbl-loc' + (bk ? ' backup' : '');
    el.innerHTML = '<div class="ll-net"><span class="ll-size">' + esc(n ? szText(n.size).replace('x', '×') : 'free') + '</span> <span class="ll-col">' + esc(bin ? 'BK | BR | GR' : (n ? n.color.toUpperCase() : '')) + '</span></div>' +
      '<svg class="bc"></svg><div class="ll-code"><span>' + esc(code) + '</span><span class="role">' + (bk ? 'BACKUP' : 'PICK') + '</span></div>';
    barcode(el.querySelector('.bc'), code, null, '8.5mm');
    return el;
  }
  function floorLabel() {
    var el = document.createElement('div'); el.className = 'lbl lbl-cmd';
    el.innerHTML = '<div class="mono" style="font-size:6.5pt">ARMORX · LOCATION</div><div class="nm">TOP · extra stock on top of racks</div><svg class="bc"></svg><div class="mono" style="font-size:6.5pt;text-align:center">TOP</div>';
    barcode(el.querySelector('.bc'), FLOOR2, null, '10mm');
    return el;
  }
  var WIN_ROWS = 'R3 Black · R4 Grey · R2 Cream · R1 White · R5 Returns';
  function returnLabel(code) { // window R5: kept empty for returns (owner 19 Dec 2026)
    var el = document.createElement('div'); el.className = 'lbl lbl-loc';
    el.innerHTML = '<div class="ll-net"><span class="ll-size">RETURNS</span></div><svg class="bc"></svg><div class="ll-code"><span>' + esc(code) + '</span><span class="role">EMPTY FOR NOW</span></div>';
    barcode(el.querySelector('.bc'), code, null, '8.5mm');
    return el;
  }
  function topSideLabel(side) { // window stock on top of the racks sits above the side whose sign covers its size; the barcode is TOP
    var rg = rngOf(side), el = document.createElement('div'); el.className = 'lbl lbl-cmd';
    el.innerHTML = '<div class="mono" style="font-size:6.5pt">ARMORX · TOP OF THE RACKS</div><div class="nm">TOP above ' + esc(side) + '</div><div class="mono" style="font-size:6.5pt;text-align:center">' + esc(rg[0].replace('x', '×') + ' to ' + rg[1].replace('x', '×')) + '</div><svg class="bc"></svg>';
    barcode(el.querySelector('.bc'), FLOOR2, null, '8mm');
    return el;
  }
  function sideSign(side, big) { // rack side sign: big side code + size range, 3 per A4 page (or one per A4 landscape when big), cut and laminate
    var rg = rngOf(side), el = document.createElement('div'), win = sideType(side) !== 'Door'; el.className = 'sign' + (big ? ' big' : '') + (win ? ' win' : '');
    el.innerHTML = '<div class="sg-side' + (/R$/.test(side) ? ' r' : '') + '">' + esc(side) + '</div><div class="sg-body"><div class="sg-rng"><div>' + esc(rg[0].replace('x', '×')) + ' <span>to</span></div><div>' + esc(rg[1].replace('x', '×')) + '</div></div>' +
      (side === 'AR' ? '<div class="sg-star">★ 210×100: C1–C3, pick R3</div>' : '') + '</div>' + (win ? '<div class="sg-rows">' + WIN_ROWS + '</div>' : ''); // window rows: one full-width line under the sign (it never pushes the sizes off the page)
    return el;
  }
  // rack layout sheet: one A4 landscape page per rack side, a picture of every box (C1-C6 left to right, R5 on top, R1 = floor)
  var CNAME = { BK: 'Black', BR: 'Brown', GR: 'Grey' };
  function rackSheet(side) {
    var COLS = window.RACK_COLS || 6, rg = rngOf(side), el = document.createElement('div'), win = sideType(side) !== 'Door'; el.className = 'rsheet';
    var t = '<div class="rs-h"><span class="rs-side">' + esc(side) + '</span><span class="rs-rng">' + esc(rg[0].replace('x', '×')) + ' to ' + esc(rg[1].replace('x', '×')) + '</span>' +
      (side === 'AR' ? '<span class="rs-star">★ 210×100: C1–C3, pick from R3</span>' : '') + '</div><table class="rs-t"><thead><tr><th></th>';
    for (var c = 1; c <= COLS; c++) t += '<th>C' + c + '</th>';
    t += '</tr></thead><tbody>';
    for (var r = 5; r >= 1; r--) {
      t += '<tr><th>R' + r + (win ? '<small>' + ['', 'White · floor', 'Cream', 'Black', 'Grey', 'Returns'][r] + '</small>' : r === 1 ? '<small>floor</small>' : '') + '</th>';
      for (var c2 = 1; c2 <= COLS; c2++) {
        var code = side + '-C' + c2 + '-R' + r, bx = BOXES[code];
        if (!bx) { t += RETURNS[code] ? '<td class="free"><div class="rs-col">RETURNS</div><div class="rs-code">' + esc(code) + '</div></td>' : '<td class="free">free</td>'; continue; }
        var list = netsAt(code), n = list[0];
        t += '<td class="' + (bx.role === 'backup' ? 'bkp' : '') + '"><div class="rs-sz">' + esc(szText(n.size).replace('x', '×')) + '</div>' +
          (bx.kind === 'bin' ? '<div class="rs-col">3 bins<div class="rs-bins">Black · Brown · Grey</div></div>' : '<div class="rs-col">' + esc(n.color) + '</div>') +
          '<div class="rs-code">' + esc(code) + (bx.role === 'backup' ? ' · <b>BACKUP</b>' : '') + '</div></td>';
      }
      t += '</tr>';
    }
    el.innerHTML = t + '</tbody></table><div class="rs-foot">' + (win ? 'ArmorX ' + (sideType(side) === 'Exhaust' ? 'exhaust' : 'window') + ' nets · side ' + esc(side) + '. C1 to C6 left to right as you face this side. One column = one size. Row = colour: ' + WIN_ROWS + ' (kept empty). Extra stock goes on top of the racks above this side (TOP).'
      : 'ArmorX door nets · side ' + esc(side) + '. C1 to C6 left to right as you face this side. R1 is the floor row. Colors always Black, Brown, Grey left to right. Extra stock goes on top of the racks (TOP).') + '</div>';
    return el;
  }
  function badgeLabel(w) {
    var el = document.createElement('div'); el.className = 'lbl lbl-badge';
    el.innerHTML = '<div class="sub mono" style="font-size:6.5pt">ARMORX · WORKER</div><div class="nm">' + esc(w.name) + '</div><div class="mono" style="font-size:6.5pt">' + esc(w.id) + ' · ' + esc(w.role) + '</div><svg class="bc"></svg>';
    barcode(el.querySelector('.bc'), w.id, null, '10mm');
    return el;
  }
  var COMMANDS = [['CMD-OUT', 'OUT · order pick'], ['CMD-FBA', 'OUT · FBA shipment'], ['CMD-RETURN', 'RETURN · back to stock'], ['CMD-DAMAGED', 'RETURN · damaged'], ['CMD-COUNT', 'COUNT · correct total'], ['CMD-SWAP', 'SWAP · backup down'], ['CMD-REFILL', 'REFILL · from TOP'], ['CMD-EMPTY', 'EMPTY · box ran out'], ['CMD-CANCEL', 'CANCEL · clear'], ['CMD-UNDO', 'UNDO · my last scan'], ['CMD-BOXCOUNT', 'BOX COUNT · count shelves'], ['QTY-1', 'Qty 1'], ['QTY-5', 'Qty 5'], ['QTY-10', 'Qty 10'], ['QTY-20', 'Qty 20'], ['QTY-25', 'Qty 25']];
  function cmdLabel(c) {
    var el = document.createElement('div'); el.className = 'lbl lbl-cmd';
    el.innerHTML = '<div class="mono" style="font-size:6.5pt">ARMORX · COMMAND</div><div class="nm">' + esc(c[1]) + '</div><svg class="bc"></svg><div class="mono" style="font-size:6.5pt;text-align:center">' + esc(c[0]) + '</div>';
    barcode(el.querySelector('.bc'), c[0], null, '10mm');
    return el;
  }
  // LABEL SIZES (owner 23 Nov 2026): the thermal printer takes two label rolls. Every label print asks which one is in it,
  // and the label fills that exact size, one label per page. A4 is only for lists and the rack side signs.
  //   Small 50 x 25 mm (page 50.3 x 25.1 mm, the ArmorX Word label template) · Large 152.4 x 101.6 mm (4 x 6 inch, always landscape:
  //   owner 23 Nov 2026 evening)
  var LBL_SIZES = { S: { name: 'Small', dim: '50 × 25 mm', page: '50.3mm 25.1mm', margin: '0.25mm 0.25mm 0 0.25mm' }, L: { name: 'Large', dim: '4 × 6 in, landscape', page: '152.4mm 101.6mm', margin: '0' } };
  function printLabels(nodes, size, done) { // done: called once the labels went to the printer (not when the size question is cancelled)
    if (size !== '50x25') { printNow(nodes, size, done); return; }
    askLabelSize(function (k) { printNow(nodes, k, done); });
  }
  function askLabelSize(go) { // which labels are in the printer? Small or Large, remembered on this phone
    var old = document.getElementById('lblAsk'); if (old) old.remove();
    var last = (S.settings && S.settings.lblSize) || 'S', el = document.createElement('div');
    el.className = 'pop'; el.id = 'lblAsk';
    el.innerHTML = '<div class="pop-card lbl-ask" role="dialog" aria-modal="true" aria-label="Label size"><h3>Which labels are in the printer?</h3><div class="lbl-ask-b">' +
      ['S', 'L'].map(function (k) { var z = LBL_SIZES[k]; return '<button type="button" class="btn' + (k === last ? ' primary' : '') + '" data-lsz="' + k + '"><b>' + z.name + '</b><span>' + z.dim + '</span></button>'; }).join('') +
      '</div><div class="small">In the print box: paper size the same as the labels, margins <b>None</b>, scale <b>100</b>, and untick <b>Headers and footers</b>.</div><button type="button" class="btn dark pop-x" data-lsz="">Cancel</button></div>';
    document.body.appendChild(el); document.body.classList.add('pop-on');
    var close = function () { el.remove(); document.body.classList.remove('pop-on'); };
    el.onclick = function (e) {
      var b = e.target.closest('[data-lsz]'); if (!b && e.target !== el) return;
      close(); if (!b || !b.dataset.lsz) return;
      S.settings = S.settings || {}; S.settings.lblSize = b.dataset.lsz; save(); go(b.dataset.lsz);
    };
  }
  function sizeBarcodes(area, big) { // a large label gets a bigger barcode: whole printer dots, quiet zones kept, never stretched
    if (!big) return;
    area.querySelectorAll('svg.bc').forEach(function (svg) {
      var modules = parseFloat(svg.getAttribute('width')) || 100, mm = 0.508;
      while ((modules + 2 * QUIET) * mm > 130 && mm > 0.254) mm -= 0.127;
      svg.style.width = (modules * mm).toFixed(3) + 'mm'; svg.style.height = '26mm'; svg.style.padding = '0 ' + (QUIET * mm).toFixed(2) + 'mm';
    });
  }
  function printNow(nodes, size, done) { // done: called once the labels went to the printer or into a PDF
    var area = document.getElementById('print-area'); area.innerHTML = '';
    nodes.forEach(function (n) { area.appendChild(n); });
    var lbl = LBL_SIZES[size];
    area.className = lbl ? 'lbl-' + size : '';
    sizeBarcodes(area, size === 'L');
    var st = document.getElementById('page-size');
    if (!st) { st = document.createElement('style'); st.id = 'page-size'; document.head.appendChild(st); }
    var dim = lbl ? lbl.page : size === 'A4' ? 'A4 landscape' : 'A4 portrait';
    st.textContent = '@page{size:' + dim + ';margin:' + (lbl ? lbl.margin : '10mm') + '}';
    if (lbl && isPhone()) { askPdf(nodes.length, size, done); return; } // a phone's print screen shows A4 until the printer is chosen: offer an exact-size PDF
    toast(lbl ? 'Opening print dialog: thermal printer, ' + lbl.name + ' labels ' + lbl.dim + ', margins None, no headers and footers.' : 'Opening print dialog: normal printer, ' + dim + '.');
    setTimeout(function () { try { window.print(); } catch (e) {} }, 150);
    if (done) done();
  }
  function isPhone() { try { return window.matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } }

  // LABELS AS PDF (owner 3 Dec 2026): a phone's print screen shows A4 until the thermal printer and its paper are chosen, and
  // some phones ignore the label size. The PDF carries the exact label size on every page (Small 50.3 x 25.1 mm, Large 152.4 x 101.6 mm
  // landscape), one label per page, pure black and white, so any phone prints it right. The labels are laid out exactly as for printing,
  // then drawn: text, black fills and borders, and the barcode bars snapped to whole dots.
  function askPdf(count, size, done) {
    var z = LBL_SIZES[size], old = document.getElementById('pdfAsk'); if (old) old.remove();
    var el = document.createElement('div'); el.className = 'pop'; el.id = 'pdfAsk';
    el.innerHTML = '<div class="pop-card lbl-ask" role="dialog" aria-modal="true" aria-label="Print labels"><h3>' + count + ' label' + (count === 1 ? '' : 's') + ' · ' + z.name + ' ' + z.dim + '</h3>' +
      '<button type="button" class="btn primary pdf-go" data-pdf="pdf"><b>Get PDF (exact size)</b><span>Best on a phone</span></button>' +
      '<div class="small">Open the PDF, tap Print or Share, choose the <b>thermal printer</b>, paper <b>' + (size === 'L' ? '4 x 6 in, landscape' : '50 x 25 mm') + '</b>, scale <b>100</b>.</div>' +
      '<div class="pdf-row"><button type="button" class="btn" data-pdf="print">Print from this page</button><button type="button" class="btn dark" data-pdf="">Cancel</button></div></div>';
    document.body.appendChild(el); document.body.classList.add('pop-on');
    var close = function () { el.remove(); document.body.classList.remove('pop-on'); };
    el.onclick = function (e) {
      var b = e.target.closest('[data-pdf]'); if (!b && e.target !== el) return;
      close(); var k = b ? b.dataset.pdf : '';
      if (k === 'print') { toast('Choose the thermal printer and paper ' + z.dim + ' in the print screen, margins None.'); setTimeout(function () { try { window.print(); } catch (x) {} }, 150); if (done) done(); }
      if (k === 'pdf') { toast('Making the PDF…'); labelsPdf(size).then(function (blob) { savePdf(blob, size, count); if (done) done(); }, function (x) { toast('Could not make the PDF (' + (x && x.message || x) + '). Use Print from this page.'); }); }
    };
  }
  function savePdf(blob, size, count) {
    var a = document.createElement('a'), d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    a.href = URL.createObjectURL(blob); a.download = 'ArmorX labels ' + LBL_SIZES[size].name + ' ' + count + ' ' + p(d.getDate()) + p(d.getMonth() + 1) + String(d.getFullYear()).slice(2) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
    toast('PDF ready: ' + count + ' label' + (count === 1 ? '' : 's') + ', ' + LBL_SIZES[size].dim + '. Open it and print on the thermal printer.');
  }
  var printCss = null;
  function printRulesCss() { // the @media print rules of styles.css, to lay the labels out on screen exactly as on paper
    if (printCss !== null) return printCss;
    var out = [];
    Array.prototype.forEach.call(document.styleSheets, function (sh) {
      var rules; try { rules = sh.cssRules; } catch (e) { return; }
      (function walk(rs) { Array.prototype.forEach.call(rs || [], function (r) {
        if (r.media && r.cssRules) { if (/\bprint\b/.test(r.media.mediaText)) Array.prototype.forEach.call(r.cssRules, function (x) { out.push(x.cssText); }); else if (!/\bscreen\b|width|pointer|hover|prefers/.test(r.media.mediaText)) walk(r.cssRules); }
      }); })(rules);
    });
    printCss = out.join('\n'); return printCss;
  }
  function pdfSnapshot(size) { // lay the print area out as paper, record what to draw on each label (in mm from the label's top left)
    var area = document.getElementById('print-area'), sim = document.createElement('style'), z = LBL_SIZES[size], PX = 25.4 / 96, pages = [];
    var css = printRulesCss(); if (!/#print-area/.test(css)) throw new Error('print layout not found');
    var sx = window.scrollX, sy = window.scrollY; sim.textContent = css; document.head.appendChild(sim);
    try {
      Array.prototype.forEach.call(area.children, function (lb) {
        var R = lb.getBoundingClientRect(), ops = [];
        var mx = function (x) { return (x - R.left) * PX; }, my = function (y) { return (y - R.top) * PX; };
        var box = function (r, c) { if (r.width > 0 && r.height > 0) ops.push({ k: 'r', x: mx(r.left), y: my(r.top), w: r.width * PX, h: r.height * PX, c: c }); };
        (function walk(el) {
          var cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return;
          var r = el.getBoundingClientRect();
          if (el.tagName === 'rect') { box(r, cs.fill && cs.fill !== 'none' ? cs.fill : '#000'); return; }
          if (!/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(cs.backgroundColor)) box(r, cs.backgroundColor);
          if (/gradient/.test(cs.backgroundImage)) stripes(cs.backgroundImage, r).forEach(function (s) { box(s, s.c); });
          ['Top', 'Right', 'Bottom', 'Left'].forEach(function (sd) {
            var w = parseFloat(cs['border' + sd + 'Width']) || 0; if (!w || cs['border' + sd + 'Style'] === 'none') return;
            var c = cs['border' + sd + 'Color'];
            box(sd === 'Top' ? { left: r.left, top: r.top, width: r.width, height: w } : sd === 'Bottom' ? { left: r.left, top: r.bottom - w, width: r.width, height: w } :
              sd === 'Left' ? { left: r.left, top: r.top, width: w, height: r.height } : { left: r.right - w, top: r.top, width: w, height: r.height }, c);
          });
          Array.prototype.forEach.call(el.childNodes, function (n) {
            if (n.nodeType === 1) { walk(n); return; }
            if (n.nodeType !== 3 || !/\S/.test(n.data)) return;
            var font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily, re = /\S+/g, m, rg = document.createRange();
            while ((m = re.exec(n.data))) {
              rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
              var rr = rg.getClientRects(); if (!rr.length) continue;
              var t = m[0]; if (cs.textTransform === 'uppercase') t = t.toUpperCase(); else if (cs.textTransform === 'lowercase') t = t.toLowerCase();
              var q = rr[0]; ops.push({ k: 't', x: mx(q.left), y: my(q.top), w: q.width * PX, h: q.height * PX, t: t, f: font, ls: cs.letterSpacing, c: cs.color });
            }
          });
        })(lb);
        pages.push({ ops: ops, ox: size === 'S' ? 0.25 : 0, oy: size === 'S' ? 0.25 : 0 });
      });
    } finally { sim.remove(); window.scrollTo(sx, sy); }
    return pages;
  }
  function stripes(bg, r) { // repeating-linear-gradient(90deg, colour a b, …): the label stripes, as plain rectangles
    var m = /repeating-linear-gradient\(90deg,\s*(.*)\)$/.exec(bg); if (!m) return [];
    var stops = [], re = /(rgba?\([^)]*\)|#[0-9a-f]+|\w+)\s+([\d.]+)px(?:\s+([\d.]+)px)?/gi, s;
    while ((s = re.exec(m[1]))) stops.push({ c: s[1], a: +s[2], b: s[3] === undefined ? null : +s[3] });
    if (!stops.length) return [];
    var segs = [], last = 0; stops.forEach(function (st) { var a = Math.max(st.a, last), b = st.b === null ? a : st.b; segs.push({ c: st.c, a: a, b: b }); last = b; });
    var per = last, out = []; if (!(per > 0.5)) return [];
    for (var x0 = 0; x0 < r.width; x0 += per) segs.forEach(function (g) { var a = x0 + g.a, b = Math.min(r.width, x0 + g.b); if (b > a) out.push({ left: r.left + a, top: r.top, width: b - a, height: r.height, c: g.c }); });
    return out;
  }
  function labelsPdf(size) {
    var pages = pdfSnapshot(size), z = LBL_SIZES[size], dims = z.page.split(' ').map(parseFloat), K = size === 'S' ? 16 : 12; // dots per mm (Small 406 dpi, Large 305 dpi)
    var W = Math.round(dims[0] * K), H = Math.round(dims[1] * K), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d'), imgs = [], i = 0;
    var dark = function (c) { var v = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(c || ''); if (!v) return !/^(#fff|#ffffff|white)$/i.test(String(c)); if (v[4] !== undefined && +v[4] < 0.5) return null; return (0.3 * v[1] + 0.59 * v[2] + 0.11 * v[3]) < 160; }; // pure black or pure white only
    function draw(pg) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      pg.ops.forEach(function (o) {
        var d = dark(o.c); if (d === null) return; ctx.fillStyle = d ? '#000' : '#fff';
        var x = (o.x + pg.ox) * K, y = (o.y + pg.oy) * K, w = o.w * K, h = o.h * K;
        if (o.k === 'r') { var x1 = Math.round(x), y1 = Math.round(y); ctx.fillRect(x1, y1, Math.max(1, Math.round(x + w) - x1), Math.max(1, Math.round(y + h) - y1)); return; }
        ctx.save(); ctx.font = o.f.replace(/([\d.]+)px/, function (a, n) { return (n * 25.4 / 96 * K) + 'px'; });
        if ('letterSpacing' in ctx && o.ls && o.ls !== 'normal') ctx.letterSpacing = (parseFloat(o.ls) * 25.4 / 96 * K) + 'px';
        var mt = ctx.measureText(o.t), asc = mt.fontBoundingBoxAscent, dsc = mt.fontBoundingBoxDescent;
        if (!(asc > 0)) { asc = parseFloat(ctx.font.match(/([\d.]+)px/)[1]) * 0.8; dsc = asc / 4; }
        ctx.textBaseline = 'alphabetic'; ctx.translate(x, y + (h - asc - dsc) / 2 + asc);
        if (mt.width > 0) ctx.scale(w / mt.width, 1); // same width as on the page, whatever font this phone has
        ctx.fillText(o.t, 0, 0); ctx.restore();
      });
      var px = ctx.getImageData(0, 0, W, H).data, row = Math.ceil(W / 8), bits = new Uint8Array(row * H);
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var p = (y * W + x) * 4; if (px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11 >= 128) bits[y * row + (x >> 3)] |= 0x80 >> (x & 7); } // 1 = white, 0 = black (paints)
      return bits;
    }
    function deflate(u8) {
      if (!window.CompressionStream) return Promise.resolve(null);
      try { var cs = new CompressionStream('deflate'), w = cs.writable.getWriter(); w.write(u8); w.close(); return new Response(cs.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); }, function () { return null; }); } catch (e) { return Promise.resolve(null); }
    }
    return new Promise(function (ok, bad) {
      (function next() {
        if (i >= pages.length) { try { ok(buildPdf(imgs, dims, W, H)); } catch (e) { bad(e); } return; }
        var raw; try { raw = draw(pages[i++]); } catch (e) { bad(e); return; }
        deflate(raw).then(function (zd) { imgs.push(zd ? { d: zd, z: 1 } : { d: raw, z: 0 }); setTimeout(next, 0); }, bad);
      })();
    });
  }
  function buildPdf(imgs, dims, W, H) { // one page per label, page = the label size, the label is a 1-bit black image filling the page
    var parts = [], off = [], len = 0, enc = new TextEncoder(), wpt = (dims[0] * 72 / 25.4).toFixed(3), hpt = (dims[1] * 72 / 25.4).toFixed(3);
    var add = function (x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    var obj = function (n, body, stream) { off[n] = len; add(n + ' 0 obj\n' + body); if (stream) { add('\nstream\n'); add(stream); add('\nendstream'); } add('\nendobj\n'); };
    var n = imgs.length, kids = [];
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>');
    imgs.forEach(function (im, i) {
      var p = 3 + i * 3, cs = enc.encode('q ' + wpt + ' 0 0 ' + hpt + ' 0 0 cm 0 g /L Do Q');
      obj(p, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + wpt + ' ' + hpt + '] /Resources << /XObject << /L ' + (p + 2) + ' 0 R >> >> /Contents ' + (p + 1) + ' 0 R >>');
      obj(p + 1, '<< /Length ' + cs.length + ' >>', cs);
      obj(p + 2, '<< /Type /XObject /Subtype /Image /Width ' + W + ' /Height ' + H + ' /ImageMask true /BitsPerComponent 1 /Decode [0 1] /Interpolate false /Length ' + im.d.length + (im.z ? ' /Filter /FlateDecode' : '') + ' >>', im.d);
    });
    var total = 3 + n * 3, xref = len, x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var k = 1; k < total; k++) x += String(off[k]).padStart(10, '0') + ' 00000 n \n';
    add(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  // ---------- views ----------
  var app = document.getElementById('app');
  function h(html) { app.innerHTML = '<div class="view">' + html + '</div>'; }
  // phones (owner 19 Dec 2026): no list scrolls sideways. Every table gets its column names on each cell, and on a phone
  // screen each row shows as a small card (styles.css .tcards). Runs whenever a page or a list is drawn.
  function thText(th) { var c = th.cloneNode(true); c.querySelectorAll('button, input, select').forEach(function (x) { x.remove(); }); return c.textContent.trim(); }
  function cardTables() {
    app.querySelectorAll('.tablewrap table:not(.wo-tbl):not(.tc-done)').forEach(function (t) {
      var hd = Array.prototype.map.call(t.querySelectorAll('thead th'), thText);
      t.classList.add('tc-done'); if (!hd.length) return;
      t.classList.add('tcards'); t.parentNode.classList.add('tc-wrap');
    });
    app.querySelectorAll('table.tcards').forEach(function (t) {
      var hd = Array.prototype.map.call(t.querySelectorAll('thead th'), thText);
      t.querySelectorAll('tbody tr').forEach(function (tr) { if (tr.dataset.tc) return; tr.dataset.tc = '1'; var i = 0; Array.prototype.forEach.call(tr.children, function (td) { var l = hd[i] || ''; if (l && td.colSpan === 1 && !td.hasAttribute('data-l')) td.setAttribute('data-l', l); i += td.colSpan || 1; }); });
    });
  }
  app.addEventListener('click', function (e) { // new look on a phone: a card row shows its Amazon SKUs when tapped
    if (!document.body.classList.contains('nl') || e.target.closest('button,a,input,select,label,textarea')) return;
    var tr = e.target.closest('table.tcards tr'); if (tr && tr.querySelector('td[data-l="Amazon SKUs"]')) tr.classList.toggle('tc-open');
  });
  if (window.MutationObserver) { var tcT = 0; new MutationObserver(function () { clearTimeout(tcT); tcT = setTimeout(cardTables, 30); }).observe(app, { childList: true, subtree: true }); }

  // opening count on the dashboard: put aways are already in the totals above; box counts still wait for Apply
  function countCard() {
    var keys = Object.keys(S.shelf || {}), put = 0, top = 0, boxes = {}, nets = {}, today = 0;
    keys.forEach(function (k) { var r = S.shelf[k], q = Number(r.qty) || 0; if (!q) return; nets[r.net] = 1; if (r.box === FLOOR2) top += q; else { put += q; boxes[r.box] = 1; } });
    S.log.forEach(function (e) { if (e.type === 'BOXADD' && isToday(e.t) && !isUndone(e)) today += Number(e.qty) || 0; });
    var waiting = Object.keys(S.counts || {}).length;
    if (!keys.length && !waiting) return '';
    return '<div class="card"><h3>Opening count</h3><div class="small">' +
      (keys.length ? 'Put away so far: <b>' + put + '</b> nets in <b>' + Object.keys(boxes).length + '</b> boxes' + (top ? ' + <b>' + top + '</b> on top of the racks' : '') + ' (' + Object.keys(nets).length + ' kinds of net' + (today ? ', ' + today + ' put away today' : '') + '). These are already in the totals above.' : '') +
      (waiting ? (keys.length ? '<br>' : '') + '<b>' + waiting + '</b> box recounts are waiting: they change stock only after <a href="#stock">Stock → Box recount → Review and apply</a>.' : '') + '</div></div>';
  }
  function shelfNets(t) { return NETS.filter(function (n) { return typeHas(t, n) && netVisible(n) && !n.topOnly; }); } // nets with a box on the racks: these can run out
  function typeWord(t, many) { return t === 'All' ? (many ? 'Nets' : 'net') : t === 'Door' ? 'Door nets' : t === 'Window' ? 'Window nets' : 'Exhaust nets'; }
  function viewDashboard() {
    var total = 0, out = 0, low = 0, dt = typeNow('dashType');
    NETS.forEach(function (n) { if (!typeHas(dt, n) || !netVisible(n)) return; total += onHand(n.id); });
    shelfNets(dt).forEach(function (n) { var q = onHand(n.id); if (q <= 0) out++; else if (q <= n.refillAt) low++; });
    var open = woOpen(), inProd = open.reduce(function (a, o) { return a + Math.max(0, o.qty - o.racked - o.rejected - (o.ready || 0) - (o.shipped || 0) - (o.closed || 0)); }, 0);
    var outToday = 0, inToday = 0;
    S.log.forEach(function (e) { if (!isToday(e.t) || isUndone(e)) return; if (e.type === 'OUT' || e.type === 'FBA') outToday += e.qty; if (e.type === 'IN' || e.type === 'RETURN' || e.type === 'WOIN') inToday += e.qty; });
    var lows = shelfNets(dt).filter(function (n) { return status(n) !== 'ok'; }).sort(function (a, b) { return (b.perDay - a.perDay) || (onHand(a.id) - onHand(b.id)); }).slice(0, 12);
    var lowRows = lows.map(function (n) {
      var need = Math.max(20, Math.ceil((n.cap - onHand(n.id)) / 20) * 20);
      var st = status(n);
      return '<tr><td><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) + '</td><td><code>' + esc(n.pick) + '</code></td><td>' + onHand(n.id) + '</td><td><span class="pill ' + (st === 'out' ? 'p-bad">Out' : 'p-warn">Low') + '</span></td><td>' + (canOrders() && !isWin(n) ? '<button class="btn" data-make="' + n.id + '" data-qty="' + need + '">Make ' + need + '</button>' : '') + '</td></tr>';
    }).join('');
    var nlLow = newLook() ? lowsNew(lows) : ''; // new look: one line per net, tick several and make ONE work order
    var perWorker = {}, today = woDaysAgo(0); // work order steps done today, per person (from the sheet)
    (woState().daily || []).forEach(function (r) { if (r.day !== today || !r.done) return; var p = perWorker[r.who] = perWorker[r.who] || { name: r.name || wname(r.who), steps: {}, n: 0 }; p.steps[r.step] = (p.steps[r.step] || 0) + r.done; p.n += r.done; });
    var wRows = Object.keys(perWorker).sort(function (a, b) { return perWorker[b].n - perWorker[a].n; }).map(function (id) { var p = perWorker[id]; return '<tr><td>' + esc(p.name) + '</td><td class="muted small">' + esc(Object.keys(p.steps).map(function (k) { return p.steps[k] + ' ' + k; }).join(', ')) + '</td><td>' + p.n + '</td></tr>'; }).join('') || '<tr><td colspan="3" class="muted">No work order steps done yet today.</td></tr>';
    if (newLook()) { // new look (owner 20 Dec 2026): a clean summary for managers. Four numbers, what is still open, what runs low; the rest folds.
      var late = open.filter(woLate).length;
      h('<div class="row" style="justify-content:space-between;align-items:center"><h2>Today at a glance</h2><div class="row" style="align-items:flex-end">' + typeSelect('dType', 'dashType') + '<a class="btn primary" href="#orders" id="dNewWo">New work order</a></div></div>' +
        amzChgNote() + '<div class="grid kpis nl-kpis">' +
        kpi(total.toLocaleString(), typeWord(dt, true) + ' in stock', '') + kpi(out + ' · ' + low, 'Out of stock · low', out ? 'bad' : low ? 'warn' : 'ok') +
        kpi(inProd, 'Nets in production' + (late ? ' · ' + late + ' late' : ''), late ? 'warn' : '') + kpi('+' + inToday + ' · −' + outToday, 'In · out today', '') + '</div>' +
        '<div class="grid2">' + dayEnd() + '<div class="card"><h3>Running low</h3>' + nlLow + '</div></div>' +
        woBoard() +
        '<details class="card nl-more"><summary><h3 style="display:inline">More: packed nets, people, last scans</h3></summary>' + woApartCard() +
        '<h3><a href="#production">Work order steps done today</a></h3><div class="tablewrap"><table><thead><tr><th>Name</th><th>Steps</th><th>Nets</th></tr></thead><tbody>' + wRows + '</tbody></table></div>' +
        '<h3><a href="#log">Last scans</a></h3><div class="tablewrap"><table><tbody>' + S.log.slice(0, 8).map(logRow).join('') + '</tbody></table></div></details>');
      lowsWire();
      var dn2 = document.getElementById('dNewWo'); if (dn2) dn2.onclick = function () { woView.tab = 'new'; woView.keep = true; };
      typeWire('dType', 'dashType', viewDashboard);
      return;
    }
    h('<div class="row" style="justify-content:space-between;align-items:center"><h2>Today at a glance</h2><div class="row" style="align-items:flex-end">' + typeSelect('dType', 'dashType') + checkBtn('chkD') + '<a class="btn primary" href="#orders" id="dNewWo">New work order</a><a class="btn dark dash-scan" href="#scan">Open scan station</a></div></div>' +
      amzChgNote() + pickCard() + woWaitNote() +
      '<div class="grid kpis">' +
      kpi(total.toLocaleString(), typeWord(dt, true) + ' in stock', '') + kpi(out, 'Nets out of stock', out ? 'bad' : 'ok') + kpi(low, 'Below refill level', low ? 'warn' : 'ok') +
      kpi(open.length + ' · ' + inProd, 'Work orders · nets in production', open.some(woLate) ? 'warn' : '') + kpi(inToday, 'In today (rack-in + returns)', '') + kpi(outToday, 'Out today (orders + FBA)', '') + '</div>' +
      countCard() +
      woBoard() + woApartCard() +
      '<div class="grid2"><div class="card"><h3>Needs attention</h3>' + (nlLow || '<div class="tablewrap"><table><thead><tr><th>Net</th><th>Rack</th><th>On hand</th><th></th><th></th></tr></thead><tbody>' + (lowRows || '<tr><td colspan="5" class="muted">Everything is above its refill level.</td></tr>') + '</tbody></table></div>') + '</div>' +
      '<div class="card"><h3><a href="#production">Work order steps done today</a></h3><div class="tablewrap"><table><thead><tr><th>Name</th><th>Steps</th><th>Nets</th></tr></thead><tbody>' + wRows + '</tbody></table></div>' +
      '<h3>Last scans</h3><div class="tablewrap"><table><tbody>' + S.log.slice(0, 8).map(logRow).join('') + '</tbody></table></div></div></div>');
    app.querySelectorAll('[data-make]').forEach(function (b) { b.onclick = function () { // owner 2 Dec 2026: a new work order for that net (was the old batch page)
      var n = BY_ID[b.dataset.make], q = b.dataset.qty;
      afterRoute = { k: 'orders', f: function () { var sz = document.getElementById('woSize'), c = document.getElementById('woCol'), qq = document.getElementById('woQty'); if (!sz) return; sz.value = n.size; c.value = n.color; qq.value = q; qq.focus(); if (qq.scrollIntoView) qq.scrollIntoView({ block: 'center' }); } };
      if (isWin(n) !== (woView.type === 'Window')) woView.lines = []; woView.type = isWin(n) ? 'Window' : 'Door'; // window nets get a window order
      woView.tab = 'new'; woView.keep = true; location.hash = '#orders'; }; });
    lowsWire();
    var dn = document.getElementById('dNewWo'); if (dn) dn.onclick = function () { woView.tab = 'new'; woView.keep = true; }; // opens the New work order form
    typeWire('dType', 'dashType', viewDashboard);
  }
  function lowNeed(n) { return Math.max(20, Math.ceil((n.cap - onHand(n.id)) / 20) * 20); }
  function lowsNew(lows) {
    if (!lows.length) return '<div class="small muted">Everything is above its refill level.</div>';
    var mk = canOrders();
    var line = function (n) { var st = status(n);
      return '<label class="nl-low">' + (mk && !isWin(n) ? '<input type="checkbox" data-lowtick="' + n.id + '">' : '<span class="nl-lowsp"></span>') + '<span class="sw sw-' + n.color + '"></span><b>' + esc(netLabel(n)) + '</b><code>' + esc(n.pick) + '</code><span class="nl-lowq">' + onHand(n.id) + '</span><span class="pill ' + (st === 'out' ? 'p-bad">Out' : 'p-warn">Low') + '</span>' + (mk && !isWin(n) ? '<span class="small muted">make ' + lowNeed(n) + '</span>' : '') + '</label>';
    };
    return '<div class="nl-lows">' + lows.slice(0, 6).map(line).join('') + '</div>' + (lows.length > 6 ? '<details class="nl-lowmore"><summary>Show ' + (lows.length - 6) + ' more</summary><div class="nl-lows">' + lows.slice(6).map(line).join('') + '</div></details>' : '') + (mk ? '<div class="row nl-lowgo"><button type="button" class="btn primary" id="lowMake" disabled>Tick the nets to make</button><button type="button" class="linkbtn" id="lowAll">Tick all</button></div><div class="small" id="lowMsg"></div>' : '');
  }
  function lowsWire() {
    var go = document.getElementById('lowMake'); if (!go) return;
    var boxes = app.querySelectorAll('[data-lowtick]');
    function ticked() { return Array.prototype.filter.call(boxes, function (b) { return b.checked; }).map(function (b) { return BY_ID[b.dataset.lowtick]; }); }
    function paintGo() { var t = ticked(), q = t.reduce(function (a, n) { return a + lowNeed(n); }, 0); go.disabled = !t.length; go.textContent = t.length ? 'Make 1 work order: ' + q + ' nets (' + t.length + ' kind' + (t.length > 1 ? 's' : '') + ')' : 'Tick the nets to make'; }
    boxes.forEach(function (b) { b.onchange = paintGo; });
    document.getElementById('lowAll').onclick = function () { var all = Array.prototype.every.call(boxes, function (b) { return b.checked; }); boxes.forEach(function (b) { b.checked = !all; }); var md = app.querySelector('.nl-lowmore'); if (md && !all) md.open = true; paintGo(); };
    go.onclick = function () {
      var t = ticked(), w = t.filter(isWin);
      if (w.length && w.length < t.length) { document.getElementById('lowMsg').textContent = 'Door nets and window nets go in separate work orders. Tick only doors or only windows.'; return; }
      woView.type = w.length ? 'Window' : 'Door'; woView.lines = t.map(function (n) { return { net: n, qty: lowNeed(n) }; });
      woView.tab = 'new'; woView.keep = true; location.hash = '#orders';
    };
  }
  function toPickCount() { var n = 0; allPicks().forEach(function (p) { if (p.state === 'done') return; Object.keys(p.lines).forEach(function (id) { var l = p.lines[id]; if (BY_ID[id] && netVisible(BY_ID[id])) n += Math.max(0, l.qty - l.picked); }); }); return n; }
  function myJobs() { // new look, worker home (owner 20 Dec 2026): what is waiting for me on the floor right now
    var pk = toPickCount(), rf = refillLists('All').rows.length, me = sess.emp, mine = 0;
    S.log.forEach(function (e) { if (e.who === me && isToday(e.t) && !isUndone(e) && e.type !== 'UNDO' && e.type !== 'USAGE') mine++; });
    return '<div class="nl-jobs"><div class="nl-jh">Your jobs</div>' +
      (pk ? '<button type="button" class="nl-job" data-job="pick"><b>' + pk + '</b><span>net' + (pk > 1 ? 's' : '') + ' to pick<small>Start picking: the app shows one box at a time</small></span><i>›</i></button>' : '') +
      (rf ? '<a class="nl-job" href="#refill"><b>' + rf + '</b><span>box' + (rf > 1 ? 'es' : '') + ' to refill from the top<small>Refill list</small></span><i>›</i></a>' : '') +
      (!pk && !rf ? '<div class="small nl-jnone">Nothing waiting. Tap IN or OUT.</div>' : '') +
      '<div class="small nl-jme">Your scans today: <b>' + mine + '</b></div></div>';
  }
  var amzTry = 0;
  function amzChgNote() { // managers (owner 23 Dec 2026): Amazon parcels whose order changed after the sticker was printed; read again every few minutes
    if (!AMZ || !AMZ.changed || !amzOk() || !can('Manager')) return '';
    var fresh = S.amzData && Date.now() - new Date(S.amzData.at).getTime() < 5 * 60000;
    if (sheetOn() && !fresh && Date.now() - amzTry > 5 * 60000) { amzTry = Date.now(); AMZ.refresh().then(function (ok) { if (ok && location.hash === '#dashboard' && !userBusy()) viewDashboard(); }); }
    var c = AMZ.changed(); if (!c.length) return '';
    return '<a class="card amz-warn dash-amz" href="#amazon"><b>Amazon: ' + c.length + ' parcel' + (c.length > 1 ? 's' : '') + ' changed after the sticker was printed.</b> <span class="small">' + esc(c.slice(0, 3).map(function (x) { return x.p.order; }).join(', ') + (c.length > 3 ? ' …' : '')) + ' · open Amazon orders to print the new sticker</span></a>';
  }
  function dayEnd() { // new look, managers (owner 20 Dec 2026): what is still open before the day ends; each line opens its page
    var picks = allPicks().filter(function (p) { return p.state !== 'done'; }), late = woOpen().filter(woLate), rf = refillLists('All').rows.length;
    var ready = woApartList().reduce(function (a, g) { return a + g.n; }, 0), rec = Object.keys(S.counts || {}).length, lbl = canOrders() ? woWaiting().length : 0;
    var L = [[picks.length, 'open pick list' + (picks.length > 1 ? 's' : ''), picks.map(function (p) { var m = pickSum(p); return esc(pickTitle(p)) + ': ' + m.got + ' of ' + m.all; }).join(' · '), '#pick'],
      [late.length, 'work order' + (late.length > 1 ? 's' : '') + ' late', late.slice(0, 4).map(function (o) { return esc(o.id); }).join(', ') + (late.length > 4 ? ' …' : ''), '#orders'],
      [lbl, 'work order' + (lbl > 1 ? 's' : '') + ' with labels to print', '', '#orders'],
      [rf, 'box' + (rf > 1 ? 'es' : '') + ' low with nets on top', 'Refill list', '#refill'],
      [ready, 'packed net' + (ready > 1 ? 's' : '') + ' not shipped', woApartList().map(function (g) { return esc(woGoes(g.dest, g.ref)) + ' ' + g.n; }).join(' · '), '#orders'],
      [rec, 'box recount' + (rec > 1 ? 's' : '') + ' waiting to apply', 'Stock → Box recount', '#stock']].filter(function (x) { return x[0]; });
    return '<div class="card nl-end"><h3>Before the day ends</h3>' + (L.length ? L.map(function (x) { return '<a class="nl-endr" href="' + x[3] + '"><b>' + x[0] + '</b><span>' + x[1] + (x[2] ? '<small>' + x[2] + '</small>' : '') + '</span><i>›</i></a>'; }).join('') : '<div class="nl-endok">✓ All clear: nothing left open today.</div>') + '</div>';
  }
  function pickCard() { // today's pick lists for the manager: the open ones, how far each is, and who said picking is done
    var lists = shownPicks(); if (!lists.length) return '';
    var open = lists.filter(function (p) { return p.state !== 'done'; }), fin = lists.length - open.length;
    return '<div class="card"><h3><a href="#pick">Pick lists</a></h3><div class="small pl-dash">' + open.map(function (p) {
      var m = pickSum(p);
      return '<div><b>' + esc(pickTitle(p)) + '</b> · ' + m.got + ' of ' + m.all + ' picked · ' + doneLine(p) + '</div>';
    }).join('') + (fin ? '<div class="muted">' + fin + ' finished today.</div>' : '') + '</div></div>';
  }

  function kpi(n, l, cls, tip) { return '<div class="card kpi ' + cls + '"><span class="n">' + n + '</span><span class="l">' + esc(l) + (tip ? ' ' + tipBtn(tip) : '') + '</span></div>'; }
  function logRow(e) {
    var n = BY_ID[e.net];
    var typ = { STAGE: 'p-mute', IN: 'p-ok', OUT: 'p-warn', FBA: 'p-warn', RETURN: 'p-ok', DAMAGED: 'p-bad', COUNT: 'p-mute', BATCH: 'p-mute', UNDO: 'p-bad' }[e.type] || 'p-mute';
    return '<tr' + (isUndone(e) ? ' class="undone"' : '') + '><td class="muted">' + fmtT(e.t) + '</td><td><span class="pill ' + typ + '">' + esc(e.type) + '</span></td><td>' + esc(wname(e.who)) + '</td><td>' + (e.wo ? '<code>' + esc(e.wo) + '</code> ' : '') + esc(n ? netLabel(n) : (e.net || '')) + '</td><td>' + (e.qty != null ? e.qty : '') + '</td><td>' + (e.loc ? '<code>' + esc(e.loc) + '</code>' : '') + '</td><td class="muted">' + esc(e.note || '') + '</td></tr>';
  }

  // ---------- scan station ----------
  var sess = { emp: null, mode: null, await: null, net: null, wo: null, loc: null, last: null };
  function viewScan() {
    // Scan station (owner 22 Nov 2026): only IN and OUT for everyone, Box recount for managers. Other actions are hidden for now
    // (their barcodes on the command sheet still work). Every save can show a check first; each person switches it on or off.
    h('<h2 class="scan-h2">Scan station</h2><div class="station"><div class="scanbox">' +
      '<div class="who-row"><div class="who">Scanning as <span class="name" id="who">—</span><span class="muted small" id="whoRole"></span></div>' +
      '<div class="small who-not">Not you? <a href="#" id="soLink">Sign out</a></div></div>' +
      '<div class="acts" id="acts"></div><div id="nlJobs"></div>' +
      '<button type="button" class="btn camBtn" id="camBtn">Scan with camera</button>' +
      '<div class="chk-w">' + checkBtn('chkS') + tipBtn('LOOK') + '</div>' +
      '<div class="prompt" id="prompt"></div>' +
      '<input id="scanIn" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Scan or type a code…" aria-label="Scan input">' +
      '<div class="feedback" id="fb" role="status">Ready.</div>' +
      '<div id="adjust"></div><div id="qbar"></div><div id="undoBar"></div>' +
      '<div class="cfm-tg"><label><input type="checkbox" id="cfmTg"' + (checkOn() ? ' checked' : '') + '><span class="tg"></span><span>Check before saving</span></label>' + tipBtn('CHECK') + '</div>' +
      '<div class="small sb-hint">' + (TOUCH ? 'Tap <b>IN</b> or <b>OUT</b>. Or tap <b>Scan with camera</b> and point at a shelf label.' : 'Keep this box selected. The scanner types the code and presses Enter. You can also type a code and press Enter.') + '</div></div>' +
      (newLook() ? (TOUCH ? '' : '<div class="card nl-last"><h3><a href="#log">Last scans on this device</a></h3><div class="tablewrap"><table><tbody>' + (S.log.slice(0, 10).map(logRow).join('') || '<tr><td class="muted">No scans yet.</td></tr>') + '</tbody></table></div></div>') : // new look: no test buttons on the live station (they send real scans)
      can('Manager') ? '<details class="card"' + (TOUCH ? '' : ' open') + '><summary><h3 style="display:inline">Test without a scanner</h3></summary><div class="small muted">Tap a code to send it as if it were scanned.</div>' +
      '<div class="small"><b>1 · Worker badge</b></div><div class="sim" id="simW"></div>' +
      '<div class="small"><b>2 · Work order net label</b></div><div class="sim" id="simB"></div>' +
      '<div class="small"><b>3 · Box label</b></div><div class="sim" id="simL"></div>' +
      '<div class="small"><b>Commands</b></div><div class="sim" id="simC"></div>' +
      '<h3 style="margin-top:6px">How it works</h3><ol class="small" style="margin:0;padding-left:1.2em;display:flex;flex-direction:column;gap:4px">' +
      '<li>You are signed in, so your name goes on every scan. Sharing a phone? Scan your <b>badge</b> and type your PIN.</li>' +
      '<li>Putting nets in: tap <b>IN</b>, type the size (e.g. 210 90), tap the color. The app shows the box in big letters. Put the nets in and tap how many. Box full: put the rest on top of the rack as full boxes (25 each) or a part box.</li>' +
      '<li>Taking nets out: tap <b>OUT</b>, type the size, tap the color. The app shows the box. Take the nets out and tap how many.</li>' +
      '<li>Made a mistake? Tap <b>Undo my last scan</b> within ' + UNDO_MIN + ' minutes and pick why.</li>' +
      '<li>Managers: <b>Box recount</b>. Scan each shelf label and type how many are in that box. Scan <b>TOP</b> for the top of the racks. Apply the counts on <a href="#stock">Stock</a>.</li>' +
      '<li>Work orders: scan the <b>net label</b> (WOMQD…) at your step and tap the one green button: <b>Received</b> when the net reaches you, <b>Done</b> when your step is finished. After Packing: rack boxes or top = put it where the app shows and scan the box (stock goes up); FBA, bulk buyer or hold = tap <b>Ready</b> and keep it apart (not in stock), then <b>Shipped</b> when it leaves.</li></ol></details>' : '') + '</div>');
    var inp = document.getElementById('scanIn');
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var v = inp.value; inp.value = ''; handle(v); } });
    if (!TOUCH) document.addEventListener('click', refocus);
    document.getElementById('soLink').onclick = function (e) { e.preventDefault(); e.stopPropagation(); signOut(); };
    // after a good scan the camera closes and you are back on this screen with the details filled in (owner, 22 Nov 2026).
    // It stays open after a wrong code (scan again) and after a batch label at rack-in (the box label comes next).
    document.getElementById('camBtn').onclick = function () { if (window.ArmorXCam) window.ArmorXCam.open(function (c) { camLast = String(c || '').trim().toUpperCase(); handle(c); }, { keep: camKeep, after: camBack }); };
    document.getElementById('acts').onclick = function (e) { var b = e.target.closest('[data-act]'); if (!b) return; e.stopPropagation(); var a = b.dataset.act;
      if (a === 'CANCEL' || a === sess.mode) handle('CMD-CANCEL'); else handle('CMD-' + a); if (!TOUCH) refocus(); };
    document.getElementById('qbar').onclick = function (e) { var b = e.target.closest('[data-q]'); if (!b) return; e.stopPropagation(); handle(b.dataset.q); if (!TOUCH) refocus(); };
    document.getElementById('nlJobs').onclick = function (e) { var b = e.target.closest('[data-job]'); if (!b) return; e.stopPropagation(); handle('CMD-TAKEOUT'); if (!TOUCH) refocus(); };
    document.getElementById('undoBar').onclick = function (e) { var b = e.target.closest('[data-undo]'); if (!b) return; e.stopPropagation(); handle('CMD-UNDO'); if (!TOUCH) refocus(); };
    var tg = document.getElementById('cfmTg');
    tg.onchange = function (e) { e.stopPropagation(); setCheck(tg.checked); toast(tg.checked ? 'Check before saving is on.' : 'Check before saving is off. Numbers save at once (very high numbers still ask).'); if (!TOUCH) refocus(); };
    tg.parentNode.onclick = function (e) { e.stopPropagation(); };
    function sim(id, codes) { var el = document.getElementById(id); if (!el) return; el.innerHTML = codes.map(function (c) { return '<button type="button" data-c="' + esc(c[0]) + '" title="' + esc(c[1] || '') + '">' + esc(c[0]) + (c[1] ? ' · ' + esc(c[1]) : '') + '</button>'; }).join(''); }
    sim('simW', S.workers.map(function (w) { return [w.id, w.name.replace(' (sample)', '')]; }));
    var simW = []; woOpen().forEach(function (o) { woNetList(o).forEach(function (x) { var nx = woNext(x, o); if (nx && simW.length < 6) simW.push([woCode(o, x), nx.say]); }); });
    sim('simB', simW);
    var picks = ['DN-210x100-BK', 'DN-210x100-GR', 'DN-200x100-BK', 'DN-250x150-GR', 'DN-210x95-BR', 'DN-205x90-GR', 'DN-210x100-BR'].map(function (id) { return [BY_ID[id].pick, BY_ID[id].size + ' ' + BY_ID[id].color]; }).concat([[FLOOR2, 'top of racks']]);
    sim('simL', picks);
    sim('simC', [['CMD-PUTAWAY', 'IN'], ['CMD-TAKEOUT', 'OUT'], ['CMD-BOXCOUNT', 'Box recount'], ['CMD-UNDO'], ['CMD-CANCEL'], ['QTY-1'], ['QTY-5'], ['QTY-20']]);
    if (app.querySelector('.sim')) app.querySelectorAll('.sim button').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); handle(b.dataset.c); if (!TOUCH) refocus(); }; });
    paint(); if (!TOUCH) inp.focus();
  }
  var camLast = '';
  function camKeep() { // stays open after a wrong code, or when a box label is the next thing to scan (rack-in, or a mode like OUT / EMPTY / REFILL / Count boxes)
    var f = document.getElementById('fb');
    return !!(f && /\bbad\b/.test(f.className)) || sess.await === 'loc' || sess.await === 'woloc' || (/^CMD-/.test(camLast) && !/^CMD-(PUTAWAY|TAKEOUT|CANCEL|UNDO)$/.test(camLast) && !!sess.mode);
  }
  function camBack() { var a = document.getElementById('adjust'); showOnPhone(a && a.innerHTML ? 'adjust' : 'fb'); }
  function refocus() { var i = document.getElementById('scanIn'); if (i && document.activeElement !== i && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.id !== 'scanIn')) i.focus(); }
  function fb(msg, kind) { var el = document.getElementById('fb'); if (el) { el.className = 'feedback ' + (kind || ''); el.innerHTML = msg; } beep(kind !== 'bad'); }
  function paint() {
    var w = worker(sess.emp);
    var who = document.getElementById('who'); if (!who) return;
    who.textContent = w ? w.name : 'nobody yet'; document.getElementById('whoRole').textContent = w ? '· ' + w.role : '';
    var p = 'Scan your worker badge';
    if (sess.emp) {
      if (sess.await === 'loc' && sess.wo) p = 'Now scan the box label for ' + esc(netLabel(BY_ID[S.batches[sess.wo].net])) + ' <span class="small">(home ' + esc(BY_ID[S.batches[sess.wo].net].home) + ')</span>';
      else if (sess.await === 'color') p = 'Which color? Tap Black, Brown or Grey below';
      else if (sess.await === 'reason') p = 'Why is the count different? Tap a reason below';
      else if (sess.await === 'ureason') p = 'Why are you undoing it? Tap a reason below';
      else if (sess.await === 'bcnet') p = 'Top of racks: pick the size, then tap the color';
      else if (sess.await === 'bctop' && sess.bc) p = 'How many boxes of ' + esc(netLabel(sess.net)) + ' are on top of the racks?';
      else if (sess.await === 'check') p = 'Check, then tap Yes';
      else if (sess.await === 'woloc') p = 'Rack-in: scan the box label';
      else if (sess.woc) p = 'Tap the step below, or scan the next net';
      else if (sess.await === 'pasize') p = paOut() ? 'OUT: which net are you taking out?' : 'IN: what net is in your hand?';
      else if (sess.await === 'paqty') p = sess.pa && BY_ID[sess.pa.net] && BY_ID[sess.pa.net].pick === FLOOR2 ? (paOut() ? 'Take the nets from the top of the racks, then type how many' : 'Put the nets on top of the racks, then type how many') : paOut() ? 'Take the nets out of the box below, then tap how many' : 'Put the nets in the box below, then tap how many';
      else if (sess.await === 'bcqty' && sess.bc) p = 'How many ' + esc(netLabel(sess.net)) + ' ' + esc(sess.bc.loc === FLOOR2 ? 'on top of the racks' : 'in ' + sess.bc.loc) + '? <span class="small">' + (sess.bc.nets.length > 1 ? 'Count only the ' + esc(sess.net.color) + ' bin · ' : '') + (sess.bc.loc === FLOOR2 ? 'number of nets: a full box is ' + TOP_BOX : 'type the number (0 if none)') + '</span>';
      else if (sess.await === 'qty') p = esc({ OUT: 'How many going out?', FBA: 'How many for FBA?', RETURN: 'How many returned?', DAMAGED: 'How many damaged?', COUNT: 'How many in total, racks plus top of racks?' }[sess.mode]) + ' <span class="small">' + esc(netLabel(sess.net)) + ' · type a number or scan QTY</span>';
      else if (sess.mode) p = esc((sess.mode === 'BOXCOUNT' ? 'Box recount' : sess.mode) + ' · ' + MODE_HELP[sess.mode]);
      else p = 'Tap IN or OUT';
    }
    document.getElementById('prompt').innerHTML = p;
    var stn = document.querySelector('.station'); if (stn) stn.classList.toggle('pa-on', paMode()); // new look: the IN / OUT steps take the screen
    var jb = document.getElementById('nlJobs'); if (jb) jb.innerHTML = newLook() && sess.emp && !sess.mode ? myJobs() : '';
    var acts = document.getElementById('acts');
    if (acts) acts.innerHTML = sess.emp ? '<div class="acts-io">' + ['PUTAWAY', 'TAKEOUT'].map(function (a) { return '<div class="io-w"><button type="button" class="act io' + (sess.mode === a ? ' on' : '') + '" data-act="' + a + '">' + esc(ACTS[a]) + '</button>' + tipBtn(a === 'PUTAWAY' ? 'IN' : 'OUT') + '</div>'; }).join('') + '</div>' +
      (sess.mode && !paMode() && sess.mode !== 'BOXCOUNT' ? '<div class="acts-h">Doing: <b>' + esc(ACTS[sess.mode]) + '</b> · <button type="button" class="linkbtn" data-act="CANCEL">stop</button></div>' : '') +
      (can('Manager') ? '<div class="acts-mg"><span class="acts-mgl">Manager</span><div class="io-w"><button type="button" class="act mg' + (sess.mode === 'BOXCOUNT' ? ' on' : '') + '" data-act="BOXCOUNT">Box recount</button>' + tipBtn('RECOUNT') + '</div></div>' : '') : '';
    var qb = document.getElementById('qbar');
    if (qb) qb.innerHTML = sess.await === 'qty' ? '<div class="qbtns">' + [1, 2, 3, 4, 5, 10, 20].map(function (q) { return '<button type="button" class="act" data-q="' + q + '">' + q + '</button>'; }).join('') + '<button type="button" class="act ghost" data-q="CMD-CANCEL">Cancel</button></div><div class="small" style="color:#cfd6db">Other number: type it in the box above and press Enter.</div>'
      : sess.await === 'bcqty' && sess.bc && sess.bc.loc !== FLOOR2 ? '<div class="qbtns">' + boxQtyButtons().map(function (q) { return '<button type="button" class="act" data-q="' + q[0] + '">' + esc(q[1]) + '</button>'; }).join('') + '<button type="button" class="act ghost" data-q="CMD-CANCEL">Cancel</button></div><div class="small" style="color:#cfd6db">Other number: type it in the box above and press Enter.</div>' : '';
    var ub = document.getElementById('undoBar'), u = undoState();
    if (ub) ub.innerHTML = u && !/reason$/.test(sess.await || '') ? '<button type="button" class="act ghost undo" data-undo="1">Undo my last scan: ' + esc(u.what) + '</button>' : '';
  }
  function boxQtyButtons() { // box recount: 0 = empty, the box's full number, and a few common numbers
    var bc = sess.bc, bx = BOXES[bc.loc], n = sess.net, full = bx ? (bx.mix ? bx.mix[n.id] : bx.cap) : 0;
    var list = [[0, '0 · empty']];
    [1, 2, 3, 5, 10].forEach(function (q) { if (q !== full) list.push([q, String(q)]); });
    if (full) list.push([full, full + ' · full']);
    return list;
  }
  var ACTS = { OUT: 'Pick for order', FBA: 'FBA shipment', SWAP: 'Swap backup down', REFILL: 'Refill box', EMPTY: 'Box is empty', RETURN: 'Customer return', DAMAGED: 'Return, damaged', COUNT: 'Count', BOXCOUNT: 'Box recount', PUTAWAY: 'IN', TAKEOUT: 'OUT' };
  // Hidden for now (owner 22 Nov 2026): Pick for order, FBA, Swap, Refill, Empty, returns and Count have no button; their barcodes still work.
  function askAction(code, box, list, r) { // a shelf label scanned with nothing chosen: IN or OUT for this box
    var adj = document.getElementById('adjust'); if (!adj) return;
    if (window.ArmorXCam) window.ArmorXCam.close();
    var n = list[0];
    fb('<code>' + esc(code) + '</code> · <b>' + esc(netLabel(n)) + '</b> · ' + (box.role === 'pick' ? 'PICK box' : 'BACKUP box') + (S.shelf[countKey(code, n.id)] ? ' · ' + counted(code, n.id) + ' in this box' : '') + (r && r.state === 'empty' ? ' · <b>marked empty</b>' : '') + '. <b>IN or OUT?</b>', 'ok');
    adj.innerHTML = '<div class="acts-io">' + [['PUTAWAY', 'IN'], ['TAKEOUT', 'OUT']].map(function (a) { return '<button type="button" class="act io" data-do="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' +
      (can('Manager') ? '<button type="button" class="act mg" data-do="BOXCOUNT" style="margin-top:8px;width:100%">Box recount</button>' : '');
    adj.querySelectorAll('[data-do]').forEach(function (b) { b.onclick = function (e) {
      e.stopPropagation(); adj.innerHTML = ''; var a = b.dataset.do; handle('CMD-' + a);
      if (a === 'BOXCOUNT') { if (sess.mode === 'BOXCOUNT') scanBox(code); } else if (paMode()) paChoose(n, code);
      if (!TOUCH) refocus();
    }; });
  }
  function handle(raw) {
    var code = String(raw || '').trim().toUpperCase();
    if (!code) return;
    if (sess.await === 'check') { // a check is open: a command leaves it (nothing saved), anything else waits for Yes or Back
      if (!/^CMD-/.test(code)) { fb('Tap <b>Yes, save</b>, or <b>Back</b> to change it.', 'warn'); return; }
      sess.await = null;
    }
    if (code === '2F') code = FLOOR2; // labels printed before 11 Nov 2026
    var woBox = sess.await === 'woloc' && sess.woc && (BOXES[code] || code === FLOOR2);
    if (sess.woc && !woBox && !/^WOMQ[DW]/.test(code) && !/^\d{7,}$/.test(code)) { sess.woc = null; if (sess.await === 'woloc') sess.await = null; } // a work order card closes on any other scan
    var adj = document.getElementById('adjust'); if (adj && !/^\d+$/.test(code) && !woBox) adj.innerHTML = '';
    if (woBox) { woRackScan(code); return; } // rack-in: the box for the work order net just scanned
    if (/^EMP-\d+$/.test(code)) {
      var w = worker(code); if (!w) { fb('Unknown badge <b>' + esc(code) + '</b>. Ask the admin to add it on the People page.', 'bad'); return; }
      if (code === sess.emp) { sess.mode = null; sess.await = null; fb('Hello ' + esc(w.name) + '.', 'ok'); paint(); return; }
      askSwitch(w); return; // someone else's badge: they type their own PIN, so nobody can scan in another person's name
    }
    if (code === 'CMD-CANCEL') { sess.woc = null; sess.mode = null; sess.await = null; sess.wo = null; sess.net = null; sess.bc = null; if (adj) adj.innerHTML = ''; fb('Cleared.', 'ok'); paint(); return; }
    if (!sess.emp) { fb('Scan your worker badge first, so the system knows who did this.', 'bad'); return; }
    if (code === 'CMD-UNDO') { startUndo(); return; }
    var m = /^CMD-(OUT|FBA|RETURN|DAMAGED|COUNT|SWAP|REFILL|EMPTY|BOXCOUNT|PUTAWAY|TAKEOUT)$/.exec(code);
    if (m && m[1] === 'COUNT' && !can('Manager')) { fb('Only a manager can change a count. Use <b>IN</b> or <b>OUT</b>.', 'bad'); return; }
    if (m && m[1] === 'BOXCOUNT' && !can('Manager')) { fb('Box recount is for managers. Use <b>IN</b> or <b>OUT</b>.', 'bad'); return; }
    if (m && m[1] === 'PUTAWAY' && sheetOn() && (S.sheetV || 0) < PA_V) { fb(OLD_SHEET + 'ask the manager.', 'bad'); return; }
    if (m && m[1] === 'TAKEOUT' && !sheetV8()) { fb(OLD_SHEET + 'use Pick for order.', 'bad'); return; }
    if (m && m[1] === 'PUTAWAY') { sess.mode = 'PUTAWAY'; sess.wo = null; sess.bc = null; fb('<b>IN.</b> Type the size of the net in your hand, tap the color, and the app shows the box.', 'ok'); paStart(); return; }
    if (m && m[1] === 'TAKEOUT') { sess.mode = 'TAKEOUT'; sess.wo = null; sess.bc = null; fb('<b>OUT.</b> Type the size of the net you are taking out, tap the color, and the app shows the box.', 'ok'); paStart(); return; }
    if (m && m[1] === 'BOXCOUNT' && !sheetNew()) { fb(OLD_SHEET + 'use the count sheet on the Stock page.', 'bad'); return; }
    if (m) { sess.mode = m[1]; sess.await = null; sess.wo = null; sess.bc = null; fb(esc(m[1] === 'BOXCOUNT' ? 'BOX RECOUNT' : m[1]) + ' mode on. ' + esc(MODE_HELP[m[1]]) + (m[1] === 'BOXCOUNT' ? ' ' + countProgressText() : ''), 'ok'); paint(); return; }
    if (/reason$/.test(sess.await || '')) { fb('Tap a reason first, or scan CANCEL.', 'bad'); return; }
    if (/^WOMQ[DW]/.test(code) || /^\d{7,}$/.test(code)) { woScan(code); return; } // a work order net (a custom net: 7+ digits): show where it is and its next step
    var q = /^QTY-(\d+)$/.exec(code) || (/^\d+$/.test(code) ? [code, code] : null);
    if (q) { applyQty(parseInt(q[1], 10)); return; }
    if (/^WO-\d+$/.test(code)) { if (paMode() && S.batches[code] && sess.pa) { paChoose(BY_ID[S.batches[code].net], null); return; } scanBatch(code); return; } // IN / OUT: a batch label fills in the size and colour
    if (BOXES[code] || BY_ID[code] || code === FLOOR2) { scanBox(code); return; }
    if (RETURNS[code]) { fb('<b>' + esc(code) + '</b> is a <b>Returns box</b> (row 5 of the window racks). It stays empty for now: put each net in the box of its colour.', 'warn'); return; }
    fb('Unknown code <b>' + esc(code) + '</b>.', 'bad');
  }
  function scanBatch(wo) {
    var b = S.batches[wo]; if (!b) { fb('Batch <b>' + esc(wo) + '</b> not found.', 'bad'); return; }
    sess.mode = null; sess.await = null; var n = BY_ID[b.net];
    if (b.stage >= 6) { fb(esc(wo) + ' is already on the rack at <code>' + esc(b.loc) + '</code>.', 'warn'); return; }
    if (b.stage === 5) { sess.wo = wo; sess.await = 'loc'; fb(esc(wo) + ' · ' + esc(netLabel(n)) + ' · ' + b.good + ' nets ready for the rack. Scan the box label.', 'ok'); paint(); return; }
    var next = b.stage + 1, prevB = { stage: b.stage, good: b.good, loc: b.loc || null };
    b.stage = next; b.history.push({ stage: next, by: sess.emp, qty: b.good, rej: 0, t: now() });
    var sev = addLog({ type: 'STAGE', stage: next, who: sess.emp, wo: wo, net: b.net, qty: b.good, note: STAGES[next] });
    remember(sev, { batch: { wo: wo, prev: prevB } });
    save(); sess.last = wo;
    fb('<b>' + esc(STAGES[next]) + '</b> done for ' + esc(wo) + ' · ' + esc(netLabel(n)) + ' · ' + b.good + ' nets · by ' + esc(wname(sess.emp)), 'ok');
    var adj = document.getElementById('adjust');
    adj.innerHTML = '<div class="qtyrow"><label class="f">Good nets<input id="adjGood" type="number" min="0" value="' + b.good + '"></label><button class="btn primary" id="adjSave">Save count</button><span class="small" style="color:#cfd6db">Only if some were rejected.</span></div>';
    document.getElementById('adjSave').onclick = function (e) {
      e.stopPropagation(); var g = parseInt(document.getElementById('adjGood').value, 10); var last = b.history[b.history.length - 1];
      if (!(g >= 0) || g > last.qty + last.rej) { toast('Enter a number up to ' + (last.qty + last.rej) + '.'); return; }
      var prev = last.qty + last.rej; last.rej = prev - g; last.qty = g; b.good = g; S.log[0].qty = g; S.log[0].note = STAGES[next] + (last.rej ? ' · ' + last.rej + ' rejected' : ''); queue({ type: 'ADJUST', who: sess.emp, wo: b.id, net: b.net, qty: g, rej: prev - g, note: 'Good count corrected at ' + STAGES[next] });
      if (S.undo && S.undo.id === sev.id && S.undo.batch) S.undo.batch.rej = last.rej; // undo also takes back the rejected nets

      save(); adj.innerHTML = ''; fb('Saved: ' + g + ' good' + (last.rej ? ', ' + last.rej + ' rejected' : '') + '.', 'ok'); refocus();
    };
    paint();
  }
  var MODE_HELP = { OUT: 'scan the PICK box', FBA: 'scan a box label or TOP', RETURN: 'scan the PICK box', DAMAGED: 'scan the PICK box', COUNT: 'scan any box of the net', BOXCOUNT: 'scan a shelf label (or TOP), then type how many nets are in that box. Stock changes only when the manager applies it on the Stock page.', PUTAWAY: 'type the size of the net in your hand, tap the color, put the nets where the app says.',
    SWAP: 'scan the backup box you are bringing down', REFILL: 'scan the empty box you are filling from the top of the racks', EMPTY: 'scan the box that just went empty' };
  function fmtD(iso) { return iso ? new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) : 'date unknown'; }
  function boxRec(code) { return S.boxes[code] || null; } // null = not tracked yet (treated as full, date unknown)
  function isEmpty(code) { var r = boxRec(code); return !!(r && r.state === 'empty'); }
  function setBox(code, rec, why) { rec.at = now(); rec.by = sess.emp; S.boxes[code] = rec; }
  function oldest2F(n) { // oldest batch that went to the top of the racks: refills take this first
    return Object.values(S.batches).filter(function (b) { return b.net === n.id && b.stage >= 6 && (b.loc === FLOOR2 || b.loc === '2F'); }).sort(function (a, b) { return a.created < b.created ? -1 : 1; })[0] || null;
  }
  function fullBackups(n) { // backups holding stock, oldest first
    return (n.backups || []).filter(function (c) { return !isEmpty(c); }).sort(function (a, b) { var x = (boxRec(a) || {}).made || '9', y = (boxRec(b) || {}).made || '9'; return x < y ? -1 : x > y ? 1 : sideOrder(a, b); });
  }
  function chooseColor(code, list) {
    if (window.ArmorXCam) window.ArmorXCam.close();
    sess.await = 'color'; sess.loc = code; paint();
    var adj = document.getElementById('adjust'), mix = (BOXES[code] || {}).mix || {};
    adj.innerHTML = '<div class="qtyrow">' + list.map(function (n) { return '<button class="btn colorbtn" data-net="' + n.id + '"><span class="sw sw-' + n.color + '"></span>' + esc(n.color) + (mix[n.id] ? ' <span class="small muted">(' + mix[n.id] + ' in box)</span>' : '') + '</button>'; }).join('') + '</div>';
    fb('<code>' + esc(code) + '</code> is a 3-bin box for ' + esc(list[0].size) + '. Which color?', 'ok');
    adj.querySelectorAll('[data-net]').forEach(function (bt) { bt.onclick = function (e) { e.stopPropagation(); adj.innerHTML = ''; pickedNet(BY_ID[bt.dataset.net], code); refocus(); }; });
  }
  function scanBox(code) {
    var box = BOXES[code], list = BY_ID[code] ? [BY_ID[code]] : netsAt(code);
    // ---- rack-in after Pack: batch goes to an EMPTY home box or to the top of the racks ----
    if (sess.await === 'loc' && sess.wo) {
      var b = S.batches[sess.wo], n = BY_ID[b.net];
      if (code !== FLOOR2) {
        if (!box || box.nets.indexOf(n.id) < 0) { fb('Wrong box. <code>' + esc(code) + '</code> is not a home of ' + esc(netLabel(n)) + '. Use <code>' + esc(homeOf(n).join(', ')) + '</code> or the top of the racks (scan <b>TOP</b>).', 'bad'); return; }
        if (box.kind === 'own' && !isEmpty(code)) {
          var empt = homeOf(n).filter(isEmpty);
          fb('First made, first shipped: <code>' + esc(code) + '</code> still has older nets (' + esc(fmtD((boxRec(code) || {}).made)) + '). New nets never go on top. ' + (empt.length ? 'Use the empty box <code>' + esc(empt.join(', ')) + '</code>' : 'Put them on top of the racks (scan <b>TOP</b>)') + '.', 'bad'); return;
        }
      }
      var own = code !== FLOOR2 && box.kind === 'own', pbx = own ? snapBoxes([code]) : {}, st = {}; st[n.id] = -b.good;
      b.stage = 6; b.loc = code; S.stock[n.id] = onHand(n.id) + b.good;
      if (own) setBox(code, { state: 'full', net: n.id, wo: b.id, made: b.created });
      b.history.push({ stage: 6, by: sess.emp, qty: b.good, rej: 0, t: now(), loc: code });
      var iev = addLog({ type: 'IN', who: sess.emp, wo: b.id, net: n.id, qty: b.good, loc: code, made: b.created, note: code === FLOOR2 ? 'Rack-in · top of racks' : 'Rack-in' });
      var ia = shelfAdd(code, n.id, b.good), ipa = {}; if (ia) ipa[ia.key] = ia;
      remember(iev, { stock: st, batch: { wo: b.id, prev: { stage: 5, good: b.good, loc: null } }, boxes: pbx, putAdd: ipa });
      save(); fb('<b>' + b.good + ' nets in</b> at <code>' + esc(code === FLOOR2 ? 'top of racks' : code) + '</code>. ' + esc(netLabel(n)) + ' now ' + onHand(n.id) + ' in total.', 'ok');
      sess.wo = null; sess.await = null; paint(); return;
    }
    if (paMode()) { paScan(code, box, list); return; }
    if (sess.mode === 'BOXCOUNT') { doBoxCount(code, box, list); return; }
    if (code === FLOOR2) {
      if (sess.mode === 'FBA') { fb('Top of racks. Now scan the product or a box label of the net going to FBA.', 'warn'); return; }
      fb('<b>TOP</b> is the top of the racks. Use it at rack-in (after Pack) for bulk stock.', 'warn'); return;
    }
    var mode = sess.mode;
    if (mode === 'SWAP') { doSwap(code, list); return; }
    if (mode === 'REFILL') { doRefill(code, list); return; }
    if (mode === 'EMPTY') {
      var pe = snapBoxes([code]); setBox(code, { state: 'empty' });
      remember(addLog({ type: 'EMPTY', who: sess.emp, net: list.length === 1 ? list[0].id : '', loc: code, note: 'Box empty' }), { boxes: pe }); save();
      var n0 = list[0], fbk = list.length === 1 && code === n0.pick ? fullBackups(n0) : [];
      fb('<code>' + esc(code) + '</code> marked empty. It is on the refill list.' + (fbk.length ? ' <b>Swap now:</b> bring down <code>' + esc(fbk[0]) + '</code> (scan SWAP, then that box).' : ''), 'ok'); paint(); return;
    }
    if (mode) {
      if ((mode === 'OUT' || mode === 'RETURN' || mode === 'DAMAGED') && box && box.role === 'backup') {
        fb('<code>' + esc(code) + '</code> is a <b>backup</b> box. Pickers only use the pick box <code>' + esc(list[0].pick) + '</code>. When it is empty, scan SWAP.', 'bad'); return;
      }
      if (list.length > 1) { chooseColor(code, list); return; }
      pickedNet(list[0], box ? code : list[0].pick); return;
    }
    var r = boxRec(code);
    if (box) { askAction(code, box, list, r); return; }
    var info = list.map(function (n) { return esc(netLabel(n)) + ' · <b>' + onHand(n.id) + '</b>'; }).join(' · ');
    fb('<code>' + esc(code) + '</code> · ' + (box ? (box.role === 'pick' ? 'PICK box' : 'BACKUP box') + (box.kind === 'bin' ? ' (3 bins)' : '') + ' · ' : '') + info + (r ? ' · ' + (r.state === 'empty' ? 'empty' : 'made ' + esc(fmtD(r.made))) : '') + '. Scan OUT, FBA, SWAP, REFILL or COUNT first.', 'warn');
  }
  function pickedNet(n, code) {
    sess.net = n; sess.loc = code; sess.await = 'qty';
    fb(esc(netLabel(n)) + ' · ' + onHand(n.id) + ' in total. Enter the quantity.', 'ok'); paint();
  }
  function doSwap(code, list) {
    var n = list[0], box = BOXES[code];
    if (!box) { fb('Scan a backup box label.', 'bad'); return; }
    if (box.role === 'pick') {
      var fb1 = fullBackups(n);
      if (!(n.backups || []).length) { fb(esc(list.length > 1 ? n.size : netLabel(n)) + ' has no backup box. Fill it from the top of the racks: scan REFILL, then this box.', 'warn'); return; }
      fb(fb1.length ? 'Bring down <code>' + esc(fb1[0]) + '</code>' + ((boxRec(fb1[0]) || {}).made ? ' (made ' + esc(fmtD(boxRec(fb1[0]).made)) + ', the oldest)' : '') + ' and scan it.' : 'All backups are empty. Use REFILL from the top of the racks.', 'warn'); return;
    }
    var pick = n.pick, fb2 = fullBackups(n);
    if (isEmpty(code)) { fb('<code>' + esc(code) + '</code> is marked empty.' + (fb2.length ? ' Use <code>' + esc(fb2[0]) + '</code>.' : ' Fill it with REFILL.'), 'bad'); return; }
    if (fb2.length && fb2[0] !== code && (boxRec(fb2[0]) || {}).made && (boxRec(code) || {}).made && boxRec(fb2[0]).made < boxRec(code).made) {
      fb('First made, first shipped: <code>' + esc(fb2[0]) + '</code> is older (' + esc(fmtD(boxRec(fb2[0]).made)) + '). Bring that one down first.', 'bad'); return;
    }
    var rec = boxRec(code) || { state: 'full', net: n.id, made: null }, ps = snapBoxes([pick, code]);
    setBox(pick, Object.assign({}, rec, { state: 'full' })); setBox(code, { state: 'empty' });
    remember(addLog({ type: 'SWAP', who: sess.emp, net: list.length === 1 ? n.id : '', loc: code, to: pick, made: rec.made || '', note: 'Swap ' + code + ' → ' + pick }), { boxes: ps });
    save(); fb('<b>Swap:</b> full box from <code>' + esc(code) + '</code> goes into <code>' + esc(pick) + '</code>. Put the empty box up in <code>' + esc(code) + '</code>. It is now on the refill list.', 'ok'); paint();
  }
  function doRefill(code, list) {
    var box = BOXES[code]; if (!box) { fb('Scan a box label.', 'bad'); return; }
    if (box.kind === 'own' && !isEmpty(code) && boxRec(code)) { fb('First made, first shipped: <code>' + esc(code) + '</code> is not empty. Never pour new nets on top. Refill it only when it is empty.', 'bad'); return; }
    var srcs = list.map(function (n) { return [n, oldest2F(n)]; });
    var made = srcs.map(function (x) { return x[1] ? x[1].created : ''; }).filter(Boolean).sort()[0] || null;
    var pr = snapBoxes([code]);
    setBox(code, { state: 'full', net: box.kind === 'own' ? list[0].id : '', wo: srcs[0][1] ? srcs[0][1].id : '', made: made });
    remember(addLog({ type: 'REFILL', who: sess.emp, net: list.length === 1 ? list[0].id : '', loc: code, wo: srcs[0][1] ? srcs[0][1].id : '', made: made || '', note: 'Refill from top of racks' + (box.kind === 'bin' ? ' · 3 bins, new nets to the back' : '') }), { boxes: pr });
    save();
    fb('<b>Refill</b> <code>' + esc(code) + '</code> from the top of the racks' + (box.kind === 'bin' ? ': top up each color bin, new nets at the back. ' : '. ') + srcs.map(function (x) { return x[1] ? esc(x[0].color) + ': take batch <b>' + esc(x[1].id) + '</b> (made ' + esc(fmtD(x[1].created)) + ', the oldest)' : ''; }).filter(Boolean).join(' · '), 'ok'); paint();
  }
  function applyQty(q, reason) {
    if (sess.await === 'bcqty' && sess.bc) { recordBoxCount(q); return; }
    if (sess.await === 'bctop' && sess.bc) { recordBoxCount(q); return; }
    if (paMode()) { if (sess.await === 'paqty') paAdd(q, false); else { fb('First type the size of the net in your hand, in the size box below.', 'warn'); paDraw(); } return; }
    if (sess.await !== 'qty' || !sess.net) {
      var adjG = document.getElementById('adjGood');
      if (adjG) { adjG.value = q; document.getElementById('adjSave').click(); return; }
      fb('A quantity needs a box first. Scan OUT, FBA, RETURN or COUNT, then a box label.', 'bad'); return;
    }
    var n = sess.net, before = onHand(n.id), mode = sess.mode;
    if (mode === 'OUT' && (pickLeft(n.id) || keptLeft(n.id))) { // pick for order of a net on the pick list: tick it off, stock already went down
      var pr = outNets(n, q, sess.loc, function () { return 'Order pick'; });
      if (pr.err) { fb('Only ' + pr.err + ' on hand for ' + esc(netLabel(n)) + '. Check the box, or scan COUNT to correct it.', 'bad'); return; }
      fb('<b>OUT ' + q + '</b> · ' + esc(netLabel(n)) + ' · ' + pickSaid(pr) + 'now ' + onHand(n.id) + ' in total.', 'ok');
      sess.await = null; sess.net = null; paint(); return;
    }
    if ((mode === 'OUT' || mode === 'FBA') && q > before) { fb('Only ' + before + ' on hand for ' + esc(netLabel(n)) + '. Check the box, or scan COUNT to correct it.', 'bad'); return; }
    if (mode === 'COUNT' && q !== before && !reason) { // every count change needs a reason
      sess.await = 'reason'; paint();
      fb('<b>Count ' + q + '</b> · ' + esc(netLabel(n)) + ' · the system had ' + before + ' (' + (q > before ? '+' : '') + (q - before) + '). <b>Why is it different?</b>', 'warn');
      reasonPicker(COUNT_REASONS, function (r) { sess.await = 'qty'; applyQty(q, r); });
      return;
    }
    if (mode === 'OUT' || mode === 'FBA') S.stock[n.id] = before - q;
    else if (mode === 'RETURN') S.stock[n.id] = before + q;
    else if (mode === 'COUNT') S.stock[n.id] = q;
    var ev = addLog({ type: mode, who: sess.emp, net: n.id, qty: q, loc: sess.loc, reason: reason || '', note: mode === 'COUNT' ? 'Counted (was ' + before + ')' + (reason ? ' · reason: ' + reason : ' · matches') : ({ OUT: 'Order pick', FBA: 'FBA shipment', RETURN: 'Customer return · good', DAMAGED: 'Customer return · damaged, not restocked' }[mode]) });
    var sd = {}; if (onHand(n.id) !== before) sd[n.id] = before - onHand(n.id);
    var sa = mode === 'OUT' || mode === 'FBA' ? shelfAdd(sess.loc, n.id, -q, true) : mode === 'RETURN' ? shelfAdd(sess.loc, n.id, q) : null, spa = {}; if (sa && sa.add) spa[sa.key] = sa;
    remember(ev, { stock: sd, putAdd: spa });
    save();
    var after = onHand(n.id), warn = after <= n.refillAt && (mode === 'OUT' || mode === 'FBA');
    fb('<b>' + esc(mode) + ' ' + q + '</b> · ' + esc(netLabel(n)) + ' · now ' + after + ' in total.' + (warn ? ' <b>Below refill level.</b>' : ''), warn ? 'warn' : 'ok');
    sess.await = null; sess.net = null; paint();
  }

  // ---------- check before saving (owner 22 Nov 2026): each person switches it on or off; a very high number always asks ----------
  function checkOn() { return !((S.settings && S.settings.noCheck) || {})[sess.emp || (S.auth && S.auth.id) || '']; }
  // New look (owner 20 Dec 2026): each person tries the new screens on their own phone with one switch in Help (off at first).
  // Both looks save exactly the same scans and numbers; only the screens differ. Page opens count per look (How it is used).
  function meId() { return sess.emp || (S.auth && S.auth.id) || ''; }
  function newLook() { return !!((S.settings && S.settings.newLook) || {})[meId()]; }
  function setLook(on) { S.settings.newLook = S.settings.newLook || {}; if (on) S.settings.newLook[meId()] = true; else delete S.settings.newLook[meId()]; save(); document.body.classList.toggle('nl', on); use('act:LOOK ' + (on ? 'new' : 'old')); }
  function nlSteps(list) { // the Amazon-style numbered steps: [label, 'done' | 'now' | ''] -> a row of circles that turn into ticks
    return '<ol class="nl-steps">' + list.map(function (x, i) { return '<li class="' + (x[1] || '') + '"><span class="nl-num">' + (x[1] === 'done' ? '✓' : i + 1) + '</span><span class="nl-lab">' + x[0] + '</span></li>'; }).join('') + '</ol>';
  }
  function recentSizes() { return (((S.settings && S.settings.recent) || {})[meId()] || []).slice(0, 6); }
  function addRecent(n) { if (!n || n.offRack) return; S.settings.recent = S.settings.recent || {}; var me = meId(), l = (S.settings.recent[me] || []).filter(function (x) { return x.s !== n.size || !!x.w !== isWin(n); }); l.unshift({ s: n.size, w: isWin(n) ? 1 : 0 }); S.settings.recent[me] = l.slice(0, 6); save(); }
  function setCheck(on) { S.settings.noCheck = S.settings.noCheck || {}; var me = sess.emp || (S.auth && S.auth.id) || ''; if (on) delete S.settings.noCheck[me]; else S.settings.noCheck[me] = true; save(); }
  // o = { title, what, rows: [[label, before, after]], notes, warn, sure }. Shows the change in #adjust; Yes saves, Back goes back.
  function check(o, go, back) {
    var adj = document.getElementById('adjust');
    if (!adj || (!o.warn && !(newLook() ? o.empty : checkOn()))) { go(); return; } // new look (owner 20 Dec 2026): only unusual numbers or an OUT that empties the box
    var was = sess.await; sess.await = 'check'; paint();
    adj.innerHTML = '<div class="cfm' + (o.warn ? ' cfm-warn' : '') + '" role="group" aria-label="Check before saving"><div class="cfm-t">' + esc(o.title) + '</div>' +
      (o.warn ? '<div class="cfm-w"><b>Are you sure?</b> ' + o.warn + '</div>' : '') +
      '<div class="cfm-what">' + esc(o.what) + '</div><div class="cfm-rows">' + (o.rows || []).map(function (r) { return '<div class="cfm-r"><span>' + esc(r[0]) + '</span><b>' + esc(String(r[1])) + ' <i>→</i> ' + esc(String(r[2])) + '</b></div>'; }).join('') + '</div>' +
      (o.notes || []).map(function (x) { return '<div class="small cfm-n">' + esc(x) + '</div>'; }).join('') +
      '<div class="cfm-b"><button type="button" class="act cfm-yes" data-cfm="1">' + (o.warn ? 'Yes, ' + esc(o.sure) + ' is right' : 'Yes, save') + '</button><button type="button" class="act ghost" data-cfm="0">Back</button></div></div>';
    fb(o.warn ? '<b>Check this number.</b> Tap Yes if it is right.' : 'Check, then tap <b>Yes, save</b>.', o.warn ? 'warn' : 'ok');
    adj.onclick = function (e) {
      var b = e.target.closest('[data-cfm]'); if (!b) return; e.stopPropagation();
      if (sess.await === 'check') sess.await = was;
      if (b.dataset.cfm === '1') go(); else { fb('Not saved. Change the number, or tap another one.', 'ok'); if (back) back(); else if (paMode()) paDraw(); else paint(); }
      if (!TOUCH) refocus();
    };
    showOnPhone('adjust');
  }
  // the small "i" next to an action: three short lines (what it does, what you enter, what changes). Texts in data/help.js.
  function tipBtn(k) { return (window.HELP_TIPS || {})[k] ? '<button type="button" class="ibtn" data-tip="' + k + '" aria-label="What is this?">i</button>' : ''; }
  function showTip(k) {
    var t = (window.HELP_TIPS || {})[k]; if (!t) return;
    var el = document.getElementById('tipPop');
    if (!el) { el = document.createElement('div'); el.id = 'tipPop'; el.className = 'pop tip-pop'; document.body.appendChild(el); }
    el.innerHTML = '<div class="pop-card tip-card" role="dialog" aria-modal="true" aria-label="' + esc(t.h) + '"><div class="tip-h">' + esc(t.h) + '</div>' +
      t.lines.map(function (l) { return '<div class="tip-l"><span>' + esc(l[0]) + '</span><div>' + l[1] + '</div></div>'; }).join('') +
      (t.more ? '<a class="small" href="#help?q=' + encodeURIComponent(t.more) + '" data-tipx="1">More in Help</a>' : '') +
      '<button type="button" class="btn dark pop-x" data-tipx="1">OK</button></div>';
    el.hidden = false;
    el.onclick = function (e) { if (e.target === el || e.target.closest('[data-tipx]')) { e.stopPropagation(); el.hidden = true; if (!TOUCH) refocus(); } };
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-tip]'); if (b) { e.preventDefault(); e.stopPropagation(); showTip(b.dataset.tip); } }, true);

  // ---------- undo my last scan, reasons for count changes ----------
  var UNDO_MIN = 15; // a worker can undo their own last scan on this device for 15 minutes
  var UNDO_REASONS = ['Wrong box', 'Wrong number', 'Wrong net or color', 'Scanned twice', 'Other'];
  var COUNT_REASONS = ['Opening count', 'Full count', 'Picked without scanning', 'Found extra nets', 'Damaged, thrown out', 'Counted wrong before', 'Other'];
  var SHEET_V = 4; // Code.gs version that understands UNDO and box counts
  var OLD_SHEET = 'The Google Sheet script is an older version. Ask the manager to paste the new google-sheet/Code.gs and deploy a new version. Until then, ';
  function sheetNew() { return !sheetOn() || (S.sheetV || 0) >= SHEET_V; }
  function clone(o) { return o == null ? null : JSON.parse(JSON.stringify(o)); }
  function snapBoxes(codes) { var o = {}; codes.forEach(function (c) { o[c] = clone(S.boxes[c] || null); }); return o; }
  function boxSig(r) { return r ? (r.state || 'full') + '|' + (r.made || '') : 'none'; }
  function undoWhat(ev) {
    if (/^WO/.test(ev.type)) return ev.note || ev.type;
    var n = BY_ID[ev.net];
    return [ev.type === 'STAGE' ? ev.note : ev.type === 'BOXCOUNT' ? 'Box recount' : ev.type === 'BOXADD' ? 'IN +' + ev.qty : ev.type === 'BOXQTY' ? 'Box change ' + ev.was + ' → ' + ev.qty : ev.type, ev.qty != null && ev.type !== 'STAGE' && ev.type !== 'BOXADD' && ev.type !== 'BOXQTY' ? ev.qty : '', n ? netLabel(n) : '', ev.wo || '', ev.loc ? (ev.loc === FLOOR2 ? 'top of racks' : ev.loc) : ''].filter(function (x) { return x !== ''; }).join(' · ');
  }
  // r = what to put back: { stock: { net: change }, batch: { wo, prev }, boxes: { code: record before }, counts: { key: record before } }
  function remember(ev, r) {
    var u = { id: ev.id, type: ev.type, t: ev.t, who: ev.who, what: undoWhat(ev), stock: r.stock || {}, batch: null, boxes: {}, counts: {}, countAdd: r.countAdd || {}, putAdd: r.putAdd || {}, picks: r.picks || {}, topParts: r.topParts || {} };
    if (r.wo) { var wx = woState().orders[r.wo.order].nets[r.wo.no]; u.wo = { order: r.wo.order, no: r.wo.no, prev: r.wo.prev, after: woSig(wx) }; }
    if (r.batch) { var b = S.batches[r.batch.wo]; u.batch = { wo: r.batch.wo, prev: r.batch.prev, after: { stage: b.stage, loc: b.loc || null }, rej: 0 }; }
    Object.keys(r.boxes || {}).forEach(function (c) { u.boxes[c] = { prev: r.boxes[c], after: boxSig(S.boxes[c]) }; });
    Object.keys(r.counts || {}).forEach(function (k) { u.counts[k] = { prev: r.counts[k], after: S.counts[k] ? Number(S.counts[k].qty) : null }; });
    S.undo = u;
  }
  function undoState() {
    var u = S.undo;
    if (!u || !sess.emp || u.who !== sess.emp) return null;
    if (Date.now() - new Date(u.t).getTime() > UNDO_MIN * 60000) return null;
    if (S.resetAt && new Date(u.t) < new Date(S.resetAt)) return null; // the inventory was reset since then
    return u;
  }
  function undoConflict(u) { // someone else changed the same thing since: do not undo blindly
    if (u.wo) { var wo = woState().orders[u.wo.order], wx = wo && wo.nets && wo.nets[u.wo.no]; if (!wx || woSig(wx) !== u.wo.after) return 'that net has moved on since then'; }
    if (u.batch) {
      var b = S.batches[u.batch.wo];
      if (!b || b.stage !== u.batch.after.stage || (b.loc || null) !== u.batch.after.loc) return 'batch ' + u.batch.wo + ' has moved on since then' + (b ? ' (now: ' + STAGES[b.stage] + ')' : '');
    }
    var bad = Object.keys(u.boxes).filter(function (c) { return boxSig(S.boxes[c]) !== u.boxes[c].after; });
    if (bad.length) return 'box ' + bad.join(', ') + ' was changed since then';
    var low = Object.keys(u.countAdd || {}).filter(function (k) { return (S.counts[k] ? Number(S.counts[k].qty) : 0) < u.countAdd[k].add; });
    if (low.length) return 'that box count is lower now than what you added';
    var lowP = Object.keys(u.putAdd || {}).filter(function (k) { return (S.shelf[k] ? Number(S.shelf[k].qty) : 0) < u.putAdd[k].add; });
    if (lowP.length) return 'that box has fewer put away now than what you added';
    var lowT = Object.keys(u.topParts || {}).filter(function (id) { var have = topOf(id).parts.slice(); return (u.topParts[id].del || []).some(function (x) { var i = have.indexOf(x); if (i < 0) return true; have.splice(i, 1); return false; }); });
    if (lowT.length) return 'the boxes on top of the rack were changed since then';
    var lowK = Object.keys(u.picks || {}).filter(function (k) { var p = k.split('|'), l = ((S.picks || {})[p[0]] || { lines: {} }).lines[p[1]]; return !l || l.picked < u.picks[k]; });
    if (lowK.length) return 'that pick list line was changed since then';
    var badC = Object.keys(u.counts).filter(function (k) { return (S.counts[k] ? Number(S.counts[k].qty) : null) !== u.counts[k].after; });
    if (badC.length) return 'that box was counted again since then';
    var neg = Object.keys(u.stock).filter(function (id) { return onHand(id) + u.stock[id] < 0; });
    if (neg.length) return 'stock of ' + neg.map(function (id) { return BY_ID[id] ? netLabel(BY_ID[id]) : id; }).join(', ') + ' would go below 0';
    return '';
  }
  function showOnPhone(id) { if (TOUCH) setTimeout(function () { var el = document.getElementById(id); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60); }
  function reasonPicker(list, done) { // tap a reason; "Other" asks for a few words
    var adj = document.getElementById('adjust'); if (!adj) return;
    showOnPhone('adjust');
    adj.innerHTML = '<div class="acts-g reasons">' + list.map(function (r) { return '<button type="button" class="act" data-why="' + esc(r) + '">' + esc(r) + '</button>'; }).join('') + '<button type="button" class="act ghost" data-why="">Cancel</button></div>';
    adj.querySelectorAll('[data-why]').forEach(function (b) { b.onclick = function (e) {
      e.stopPropagation(); var r = b.dataset.why;
      if (!r) { adj.innerHTML = ''; sess.await = null; sess.net = null; fb('Cancelled. Nothing was changed.', 'ok'); paint(); resumeMode(); if (!TOUCH) refocus(); return; } // the mode stays on
      if (r !== 'Other') { adj.innerHTML = ''; done(r); if (!TOUCH) refocus(); return; }
      adj.innerHTML = '<div class="qtyrow"><label class="f" style="flex:1">What happened?<input id="whyTxt" maxlength="80" style="width:100%"></label><button type="button" class="btn primary" id="whyOk">Save</button></div>';
      var t = document.getElementById('whyTxt'), ok = function (ev) { if (ev) ev.stopPropagation(); var v = t.value.trim(); if (!v) { toast('Type a few words.'); return; } adj.innerHTML = ''; done('Other: ' + v); if (!TOUCH) refocus(); };
      document.getElementById('whyOk').onclick = ok; t.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } }; t.focus();
    }; });
  }
  function resumeMode() { // after an undo or a cancelled undo, IN / OUT carries on where it was
    if (sess.woc) { woCard(false); return; }
    if (!paMode()) return;
    if (!sess.pa) { paStart(); return; }
    sess.await = sess.pa.net ? 'paqty' : 'pasize'; paDraw();
  }
  function startUndo() {
    if (!sheetNew()) { fb(OLD_SHEET + 'fix mistakes with COUNT.', 'bad'); return; }
    var u = undoState();
    if (!u) { fb('Nothing to undo. You can undo only your own last scan on this device, within ' + UNDO_MIN + ' minutes. For an older mistake, scan COUNT and type the right number.', 'warn'); resumeMode(); return; }
    var c = undoConflict(u);
    if (c) { fb('Cannot undo: ' + esc(c) + '. Scan COUNT and type the right number instead.', 'bad'); resumeMode(); return; }
    sess.wo = null; sess.net = null; sess.bc = null; sess.await = 'ureason'; paint(); // the mode stays on, so a box count carries on after an undo
    fb('Undo <b>' + esc(u.what) + '</b>? <b>Tap why.</b>', 'warn');
    reasonPicker(UNDO_REASONS, doUndo);
  }
  function doUndo(reason) {
    var u = undoState(); sess.await = null;
    if (!u) { fb('Too late to undo. Scan COUNT and type the right number.', 'bad'); paint(); return; }
    var c = undoConflict(u); if (c) { fb('Cannot undo: ' + esc(c) + '.', 'bad'); paint(); return; }
    var ev = { type: 'UNDO', who: sess.emp, undoes: u.id, undoType: u.type, reason: reason, note: 'Undo ' + u.what + ' · reason: ' + reason, stock: u.stock, boxes: {}, counts: {} };
    var ids = Object.keys(u.stock);
    ids.forEach(function (id) { S.stock[id] = onHand(id) + u.stock[id]; });
    if (ids.length === 1) { ev.net = ids[0]; ev.qty = u.stock[ids[0]]; }
    if (u.batch) {
      var b = S.batches[u.batch.wo], p = u.batch.prev;
      b.stage = p.stage; b.good = p.good; b.loc = p.loc; b.history = b.history.filter(function (h) { return h.stage <= p.stage; });
      ev.wo = b.id; ev.net = ev.net || b.net;
      ev.batch = { wo: b.id, stage: p.stage, good: p.good, loc: p.loc || '', rej: u.batch.rej || 0 };
    }
    Object.keys(u.boxes).forEach(function (code) {
      var pr = u.boxes[code].prev;
      if (pr) S.boxes[code] = pr; else delete S.boxes[code];
      ev.boxes[code] = pr ? { state: pr.state || 'full', net: pr.net || '', wo: pr.wo || '', made: pr.made || '' } : null;
    });
    Object.keys(u.counts).forEach(function (k) {
      var pr = u.counts[k].prev;
      if (pr) S.counts[k] = pr; else delete S.counts[k];
      ev.counts[k] = pr ? { box: pr.box, net: pr.net, qty: pr.qty } : null;
      ev.loc = ev.loc || k.split('|')[0]; ev.net = ev.net || k.split('|')[1];
    });
    if (Object.keys(u.countAdd || {}).length) ev.countsAdd = {};
    Object.keys(u.countAdd || {}).forEach(function (k) { // put away: take only these nets back off, other phones' adds stay
      var a = u.countAdd[k], q = (S.counts[k] ? Number(S.counts[k].qty) : 0) - a.add;
      if (a.drop && q <= 0) delete S.counts[k]; else if (S.counts[k]) S.counts[k].qty = Math.max(0, q);
      ev.countsAdd[k] = { add: -a.add, drop: a.drop }; ev.loc = ev.loc || k.split('|')[0]; ev.net = ev.net || k.split('|')[1];
    });
    if (Object.keys(u.putAdd || {}).length) ev.putAdd = {};
    Object.keys(u.putAdd || {}).forEach(function (k) { // put away: take only these nets back off the box number (stock comes back above)
      var a = u.putAdd[k], q = (S.shelf[k] ? Number(S.shelf[k].qty) : 0) - a.add;
      if (a.drop && q <= 0) delete S.shelf[k]; else if (S.shelf[k]) S.shelf[k].qty = Math.max(0, q);
      ev.putAdd[k] = { add: -a.add, drop: a.drop }; ev.loc = ev.loc || k.split('|')[0];
    });
    if (Object.keys(u.topParts || {}).length) ev.topParts = u.topParts;
    Object.keys(u.topParts || {}).forEach(function (id) { var r = S.shelf[countKey(FLOOR2, id)]; if (r) r.parts = fitParts(partsOps(topOf(id).kept, u.topParts[id]), Number(r.qty) || 0); });
    if (Object.keys(u.picks || {}).length) ev.picks = {};
    Object.keys(u.picks || {}).forEach(function (k) { var p = k.split('|'); pickTick(p[0], p[1], -u.picks[k]); ev.picks[k] = -u.picks[k]; ev.net = ev.net || p[1]; });
    S.log.forEach(function (e) { if (e.id === u.id && !isUndone(e)) { e.undone = true; e.note = (e.note || '') + ' · UNDONE'; } });
    if (u.wo) { // a work order scan: the net goes back to where it was; the sheet works out the rest (stock, box, numbers)
      var wo = woState().orders[u.wo.order]; wo.nets[u.wo.no] = u.wo.prev; woCount(wo);
      ev = { type: 'WOUNDO', who: sess.emp, undoes: u.id, reason: reason, order: wo.id, net: woNetId(wo, u.wo.prev), note: 'Undo ' + u.what + ' · reason: ' + reason };
    }
    S.undo = null; addLog(ev); save();
    var n = ev.net && BY_ID[ev.net];
    fb('<b>Undone:</b> ' + esc(u.what) + '. Reason saved: ' + esc(reason) + '.' + (n ? ' ' + esc(netLabel(n)) + ' is ' + onHand(n.id) + ' in total.' : ''), 'ok');
    paint(); resumeMode();
  }

  // ---------- box recount (managers): scan the shelf, type the number ----------
  function countKey(box, net) { return box + '|' + net; }
  // ---------- put away (opening count, net first): type the size, tap the color, the app says where it goes ----------
  // The worker has a few nets of one size and color in hand. Each tap ADDS to stock straight away and to that box's number,
  // so many small trips and several phones add up. No Apply step: the dashboard shows the new total at once.
  var PA_V = 7; // Code.gs version where a put away (BOXADD) adds to stock straight away and keeps the number per box
  // the size box on IN and OUT (owner 19 Dec 2026): a door size, a window or exhaust size typed either way round (120 90 = 90x120),
  // feet as 3 4 or 3x4 ft. A window size that is not on the racks is offered too: its nets go on top of the racks above its side.
  // The only sizes that ask "door or window" are the made-to-order window sizes with a door's numbers (80x190 window, 190x80 door).
  function netVisible(n) { return !isWin(n) || winOn(); }
  function sizeHits(v) {
    var nums = (String(v).match(/\d+(?:\.\d+)?/g) || []).map(Number), d = String(v).replace(/[^\d]/g, ''); if (!nums.length) return [];
    var seen = {}, out = [], cands = NETS.filter(netVisible).map(function (n) { return { size: n.size, type: n.type, top: !!n.offRack }; });
    if (winOn()) (window.WINDOW_TOP_SIZES || []).forEach(function (z) { cands.push({ size: z, type: 'Window', top: true, made: true }); });
    cands.forEach(function (c) {
      if (seen[c.size]) return;
      var m = /^([\d.]+)x([\d.]+)/.exec(c.size), a = Number(m[1]), b = Number(m[2]), win = c.type !== 'Door', digs = [m[1] + m[2]].concat(win ? [m[2] + m[1]] : []).map(function (x) { return x.replace(/\D/g, ''); });
      var exact = nums.length >= 2 && ((nums[0] === a && nums[1] === b) || (nums[0] === b && nums[1] === a));
      var part = nums.length >= 2 && ((nums[0] === a && String(b).indexOf(String(nums[1])) === 0) || (win && nums[0] === b && String(a).indexOf(String(nums[1])) === 0));
      var pre = digs.some(function (x) { return x.indexOf(d) === 0; });
      if (c.made ? (exact || part) : (exact || part || pre)) { seen[c.size] = 1; out.push({ size: c.size, type: c.type, exact: exact, top: c.top, made: !!c.made }); }
    });
    out.sort(function (x, y) { return (y.exact ? 1 : 0) - (x.exact ? 1 : 0) || (x.made ? 1 : 0) - (y.made ? 1 : 0); });
    return out;
  }
  function sizeBtnText(x, mixed) { return szText(x.size).replace('x', ' × ') + (x.type !== 'Door' || mixed ? ' · ' + x.type + (x.top ? ', top only' : '') : ''); }
  function boxCap(c, id) { var b = BOXES[c]; return b ? (b.mix ? b.mix[id] : b.cap) : 0; }
  function counted(c, id) { var r = S.shelf[countKey(c, id)]; return r ? Number(r.qty) : 0; } // nets in that box now (put away, picks, box changes)
  // change the number in a box (or TOP) by d, like Code.gs does. onlyIfKnown: a pick from a box with no number yet changes nothing
  function shelfAdd(loc, id, d, onlyIfKnown) {
    if (!loc || !d) return null; loc = loc === '2F' ? FLOOR2 : loc;
    var k = countKey(loc, id), r = S.shelf[k];
    if (!r) { if (onlyIfKnown || d < 0) return null; S.shelf[k] = { box: loc, net: id, qty: d, at: now(), by: sess.emp }; return { key: k, add: d, drop: true }; }
    var a = Math.max(-Number(r.qty), d), w = Number(r.qty); r.qty = w + a; r.at = now(); r.by = sess.emp;
    if (loc === FLOOR2) r.parts = fitParts(fitParts(r.parts, w), r.qty);
    return { key: k, add: a, drop: false };
  }
  function sheetV8() { return !sheetOn() || (S.sheetV || 0) >= BOXQTY_V; }
  function topBox(n) { return isWin(n) ? 0 : TOP_BOX; }
  function topOf(id) { var r = S.shelf[countKey(FLOOR2, id)]; return topSplit(r ? r.qty : 0, r ? r.parts : [], topBox(BY_ID[id])); } // nets on top as full boxes + part boxes
  function boxTotal(c) { return (BOXES[c] ? BOXES[c].nets : []).reduce(function (a, id) { return a + counted(c, id); }, 0); }
  function boxKnown(c) { return (BOXES[c] ? BOXES[c].nets : []).some(function (id) { return !!S.shelf[countKey(c, id)]; }); }
  function inBoxes(id) { var n = BY_ID[id]; return homeOf(n).reduce(function (a, c) { return a + counted(c, id); }, 0); }
  // A manager sets the number in one box (or TOP): stock moves by the difference. Also used row by row by the Excel upload.
  var BOXQTY_V = 8;
  function setBoxQty(loc, id, q, reason, upload, opt) {
    opt = opt || {};
    var n = BY_ID[id], k = countKey(loc, id), was = counted(loc, id), d = q - was, prev = !!S.shelf[k], top = loc === FLOOR2;
    var own = !top && BOXES[loc] && BOXES[loc].kind === 'own', pbx = !top ? snapBoxes([loc]) : {}, t0 = top ? topOf(id) : null;
    S.shelf[k] = { box: loc, net: id, qty: q, at: now(), by: sess.emp };
    if (top) S.shelf[k].parts = fitParts(opt.parts || t0.kept, q); // the manager's part boxes, or the ones there (fitted to the new number)
    S.stock[id] = Math.max(0, onHand(id) + d);
    var state = '';
    if (loc !== FLOOR2 && !opt.keepState) { var tot = boxTotal(loc); if (tot === 0 && !isEmpty(loc)) state = 'empty'; else if (tot > 0 && isEmpty(loc)) state = 'full'; }
    if (state) setBox(loc, state === 'empty' ? { state: 'empty' } : { state: 'full', net: own ? id : '', wo: '', made: null });
    var ev = addLog({ type: 'BOXQTY', who: sess.emp, net: id, qty: q, was: was, loc: loc, reason: reason, upload: upload || '', boxState: state, boxNet: own ? id : '', parts: top && opt.parts ? S.shelf[k].parts : undefined,
      note: (upload ? 'Excel upload ' + upload + ': ' : 'Box change: ') + (top ? 'top of racks ' + topText(t0) + ' → ' + topText(topOf(id)) : loc + ' ' + was + ' → ' + q) + ' · reason: ' + reason });
    var st = {}; st[id] = -d; var pa = {}; pa[k] = { add: d, drop: !prev }; var tp = {}; if (top) tp[id] = { add: t0.kept, del: S.shelf[k].parts };
    if (!upload && !opt.noUndo) remember(ev, { stock: st, putAdd: pa, boxes: state ? pbx : {}, topParts: tp });
    return { ev: ev, d: d, was: was, n: n };
  }
  function paBox(n) { var hs = homeOf(n); for (var i = 0; i < hs.length; i++) if (counted(hs[i], n.id) < boxCap(hs[i], n.id)) return hs[i]; return n.pick; } // first box with room
  function locHint(c) {
    var m = /^([A-Z])([LRFB])-C(\d)-R(\d)$/.exec(c); if (!m) return '';
    var win = sideType(m[1] + m[2]) !== 'Door', row = win ? { 1: 'White row, floor', 2: 'Cream row', 3: 'Black row', 4: 'Grey row', 5: 'Returns row, top' }[m[4]] : (m[4] === '1' ? 'floor' : m[4] === '5' ? 'top row' : '');
    return 'Rack ' + m[1] + ' · ' + ({ L: 'left side', R: 'right side', F: 'front face', B: 'back face' })[m[2]] + ' · column ' + m[3] + ' · row ' + m[4] + (row ? ' (' + row + ')' : '');
  }
  function paMode() { return sess.mode === 'PUTAWAY' || sess.mode === 'TAKEOUT'; }
  function paOut() { return sess.mode === 'TAKEOUT'; } // OUT: same steps as IN, but the nets come out of the box
  function outBox(n) { // OUT: the pick box if it has nets, else the first box of this net that has nets
    var hs = homeOf(n), has = hs.filter(function (c) { return counted(c, n.id) > 0; });
    return has.indexOf(n.pick) >= 0 ? n.pick : has[0] || n.pick;
  }
  function paStart() { sess.pa = { net: null, box: null, size: null, last: (sess.pa || {}).last || null }; sess.await = 'pasize'; paDraw(); }
  function paDraw() {
    var adj = document.getElementById('adjust'); if (!adj || !paMode()) return;
    var pa = sess.pa || {}; paint();
    var nl = newLook(), step = !pa.net ? (pa.size ? 2 : 1) : 3;
    var bar = nl ? '<div class="nl-pa">' + nlSteps([['Size', step > 1 ? 'done' : 'now'], ['Colour', step > 2 ? 'done' : step === 2 ? 'now' : ''], ['How many', step === 3 ? 'now' : '']]) +
      '<button type="button" class="nl-cam" data-pa-cam="1" aria-label="Scan with camera" title="Scan with camera">📷</button></div>' : '';
    var rec = nl && step === 1 ? recentSizes() : [];
    if (!pa.net) {
      var last = pa.last && BY_ID[pa.last], todoH = nl && paOut() && !pa.size ? pickToDo() : '';
      adj.innerHTML = '<div class="pa">' + bar + (last ? '<button type="button" class="act pa-same" data-pa-net="' + last.id + '">Same net again: ' + esc(netLabel(last)) + '</button>' : '') +
        (rec.length ? '<div class="pa-step">Your last sizes</div><div class="pa-sizes nl-recent">' + rec.map(function (x) { return '<button type="button" class="act" data-pa-size="' + esc(x.s) + '" data-win="' + (x.w ? 1 : '') + '">' + esc(szText(x.s).replace('x', ' × ')) + (x.w && !/FT$/i.test(x.s) ? ' <small>window</small>' : '') + '</button>'; }).join('') + '</div>' : '') +
        (pa.size ? '<div class="pa-step">' + esc(szText(pa.size).replace('x', ' × ')) + ' · which color?' + (pa.win ? ' ' + tipBtn('WINCOL') : '') + '</div><div class="pa-cols">' +
          (pa.win && !NETS.some(function (n) { return n.size === pa.size && isWin(n) && !n.offRack; }) ? WIN_COLORS.map(function (c) { return '<button type="button" class="act pa-col" data-pa-win="' + esc(winId(pa.size, c)) + '"><span class="sw sw-' + c + '"></span>' + c + '</button>'; }).join('') :
          NETS.filter(function (n) { return n.size === pa.size; }).sort(function (a, b) { return COLORS.indexOf(a.color) - COLORS.indexOf(b.color); }).map(function (n) { return '<button type="button" class="act pa-col" data-pa-net="' + n.id + '"><span class="sw sw-' + n.color + '"></span>' + esc(n.color) + (n.topOnly ? ' <small>(top)</small>' : '') + '</button>'; }).join('')) +
          '</div><button type="button" class="act ghost" data-pa-back="1">Other size</button>'
        : todoH + '<label class="pa-step" for="paSize">' + (todoH ? 'Or type the size of the net in your hand' : 'Size of the net in your hand') + (winOn() ? ' ' + tipBtn('WINSIZE') : '') + '</label><input id="paSize" class="pa-in" inputmode="decimal" autocomplete="off" placeholder="' + (winOn() ? 'type e.g. 210 90 or 90 120' : 'type e.g. 210 90') + '"><div class="pa-sizes" id="paList"></div>' + (paOut() && !nl ? pickToDo() : '')) + '</div>';
      var inp = document.getElementById('paSize');
      if (inp) {
        var list = function () {
          var d = inp.value.replace(/\D/g, ''), hits = d ? sizeHits(inp.value).slice(0, 12) : [], mixed = hits.some(function (x) { return x.type === 'Door'; }) && hits.some(function (x) { return x.type !== 'Door'; });
          document.getElementById('paList').innerHTML = hits.map(function (x) { return '<button type="button" class="act' + (x.made ? ' pa-make' : '') + '" data-pa-size="' + esc(x.size) + '" data-win="' + (x.type !== 'Door' ? 1 : '') + '">' + esc(sizeBtnText(x, mixed)) + '</button>'; }).join('') +
            (mixed ? '<div class="small" style="color:#cfd6db">Door or window? Tap the one in your hand.</div>' : '') +
            (d && !hits.length ? '<div class="small" style="color:#cfd6db">No net size matches ' + esc(inp.value) + '. Check the size on the net.</div>' : '');
        };
        inp.oninput = list; inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); var b = adj.querySelector('[data-pa-size]'); if (b) b.click(); } };
        list(); if (!TOUCH || (!last && !todoH)) inp.focus(); // picker view: no keyboard over the next box
      }
    } else if (BY_ID[pa.net] && BY_ID[pa.net].pick === FLOOR2) { // a net kept only on top of the racks: no box, only the top
      var tn = BY_ID[pa.net], tout = paOut();
      adj.innerHTML = '<div class="pa pa-card' + (tout ? ' pa-outc' : '') + '">' + bar + '<div class="pa-net"><span class="sw sw-' + tn.color + '"></span>' + esc(netLabel(tn).replace('x', ' × ')) + '<span class="pa-tot">' + onHand(tn.id) + ' in stock</span></div>' +
        (tout ? pickNote(tn) : '') +
        '<div class="pa-go">' + (tout ? 'Take it from the top of the racks' : 'Put it on top of the racks') + '</div><div class="pa-loc">TOP · ' + esc(topWhere(tn).slice(4)) + '</div><div class="pa-hint">' + esc(tn.offRack ? 'Not on the racks: kept in boxes on top of the racks, above side ' + tn.side + '.' : tn.color + ' nets are kept only on top of the racks, above side ' + tn.side + '.') + ' ' + '</div>' +
        topBlock(tout, topOf(tn.id), true) +
        '<button type="button" class="act ghost" data-pa-back="1">Choose another net</button></div>';
    } else {
      var n = BY_ID[pa.net], c = pa.box, have = counted(c, n.id), known = !!S.shelf[countKey(c, n.id)], cap = boxCap(c, n.id), out = paOut();
      var others = homeOf(n).filter(function (x) { return x !== c; });
      adj.innerHTML = '<div class="pa pa-card' + (out ? ' pa-outc' : '') + '">' + bar + '<div class="pa-net"><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n).replace('x', ' × ')) + '<span class="pa-tot">' + onHand(n.id) + ' in stock</span></div>' +
        (out ? pickNote(n) : '') +
        '<div class="pa-go">' + (out ? 'Take it out of box' : 'Put it in box') + '</div><div class="pa-loc">' + esc(c) + '</div><div class="pa-hint">' + esc(locHint(c)) + '</div>' +
        '<div class="pa-have">In this box: <b>' + (known ? have : '—') + '</b>' + (cap ? ' · a full box holds ' + cap : '') + (!out && cap && have >= cap ? ' · <b>box is full</b>' : '') + '</div>' +
        '<div class="pa-step">' + (out ? 'How many did you take out?' : 'How many did you put in?') + '</div><div class="qbtns">' + [1, 2, 3, 4, 5, 10].map(function (q) { return '<button type="button" class="act pa-add" data-pa-add="' + q + '">' + (out ? '−' : '+') + q + '</button>'; }).join('') + '</div>' +
        '<div class="qtyrow"><label class="f">Other number<input id="paQty" type="number" min="1" inputmode="numeric"></label><button type="button" class="btn primary" data-pa-other="1">' + (out ? 'Take out' : 'Add') + '</button></div>' +
        topBlock(out, topOf(n.id)) +
        (others.length ? '<div class="small pa-others">' + (out ? 'Other boxes: ' : 'This net also has boxes: ') + others.map(function (x) { return '<button type="button" class="linkbtn" data-pa-box="' + x + '">' + esc(x) + (S.shelf[countKey(x, n.id)] ? ' (' + counted(x, n.id) + ')' : '') + '</button>'; }).join(' ') + '</div>' : '') +
        '<button type="button" class="act ghost" data-pa-back="1">Choose another net</button></div>';
    }
    var oq = document.getElementById('paQty'), tq = document.getElementById('paTopQty'), tn = document.getElementById('paTopN');
    if (oq) oq.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); var v = parseInt(oq.value, 10); if (v > 0) paAdd(v, 'box'); } };
    if (tq) tq.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); var v = parseInt(tq.value, 10); if (v > 0) paAdd(v, 'part'); } };
    if (tn) tn.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); var v = parseInt(tn.value, 10); if (v > 0) paAdd(v, 'full'); } };
    adj.onclick = function (e) {
      if (e.target.closest('[data-pa-cam]')) { e.stopPropagation(); var cb = document.getElementById('camBtn'); if (cb) cb.click(); return; }
      var b = e.target.closest('[data-pa-picked],[data-pa-skip],[data-pa-size],[data-pa-net],[data-pa-win],[data-pa-back],[data-pa-add],[data-pa-topfull],[data-pa-toppart],[data-pa-topother],[data-pa-box],[data-pa-other],[data-st]'); if (!b) return; e.stopPropagation();
      var d = b.dataset;
      if (d.paPicked) { var pn = BY_ID[d.paPicked]; if (pn) { paChoose(pn, null); paAdd(+b.dataset.q, 'box'); } }
      else if (d.paSkip) { sess.pa.skip = (sess.pa.skip || []).concat([d.paSkip]); paDraw(); }
      else if (d.paSize) { sess.pa.size = d.paSize; sess.pa.win = !!b.dataset.win; paDraw(); }
      else if (d.paNet) paChoose(BY_ID[d.paNet], null);
      else if (d.paWin) { var wn = winNet(d.paWin); if (wn) paChoose(wn, null); }
      else if (d.paBack) { sess.pa.net = null; sess.pa.size = null; sess.await = 'pasize'; paDraw(); }
      else if (d.paAdd) paAdd(+d.paAdd, 'box');
      else if (d.st) stepIt(b, +d.st, 1);
      else if (d.paTopfull) { var nv = parseInt(document.getElementById('paTopN').value, 10); if (nv > 0) paAdd(nv, 'full'); else toast('Type how many full boxes.'); }
      else if (d.paToppart) paAdd(+d.paToppart, 'partbox');
      else if (d.paBox) { sess.pa.box = d.paBox; paDraw(); }
      else if (d.paTopother) { var tv = parseInt(document.getElementById('paTopQty').value, 10); if (tv > 0) paAdd(tv, 'part'); else toast(paOut() ? 'Type how many nets you took.' : 'Type how many nets are in that box.'); }
      else if (d.paOther) { var v = parseInt(document.getElementById('paQty').value, 10); if (v > 0) paAdd(v, 'box'); else toast(paOut() ? 'Type how many you took out.' : 'Type how many you put in.'); }
      if (!TOUCH) refocus();
    };
  }
  function pickToDo() { // OUT (owner 2 Dec 2026): the nets still to pick on open lists, in walking order. Tap one = size and colour filled in.
    var left = {}; allPicks().forEach(function (p) { if (p.state === 'done') return; Object.keys(p.lines).forEach(function (id) { var l = p.lines[id], k = Math.max(0, l.qty - l.picked); if (k && BY_ID[id]) left[id] = (left[id] || 0) + k; }); });
    var ids = Object.keys(left).map(function (id) { return BY_ID[id]; }).filter(netVisible).sort(pickCmp);
    if (!ids.length) return '';
    if (newLook()) { // picker view (owner 20 Dec 2026): one box at a time in walking order; Picked takes them out, then the next
      var skip = (sess.pa && sess.pa.skip) || [], todo = ids.filter(function (n) { return skip.indexOf(n.id) < 0; }), nx = todo[0] || ids[0], top = nx.pick === FLOOR2;
      if (!todo.length && sess.pa) sess.pa.skip = [];
      return '<div class="nl-next"><div class="nl-nh">Next to pick <span>' + (ids.indexOf(nx) + 1) + ' of ' + ids.length + '</span></div><div class="nl-nbox">' + esc(top ? pickBox(nx) : outBox(nx)) + '</div>' +
        '<div class="nl-nnet"><span class="sw sw-' + nx.color + '"></span>' + esc(netLabel(nx).replace('x', ' × ')) + ' · pick <b>' + left[nx.id] + '</b></div>' +
        '<div class="nl-nb">' + (top ? '<button type="button" class="act nl-picked" data-pa-net="' + nx.id + '">Open</button>' : '<button type="button" class="act nl-picked" data-pa-picked="' + nx.id + '" data-q="' + left[nx.id] + '">Picked ' + left[nx.id] + '</button>') +
        (ids.length > 1 ? '<button type="button" class="act ghost" data-pa-skip="' + nx.id + '">Skip</button>' : '') + '</div><div class="small nl-nhint">Or scan the shelf label. Took a different number? Tap the net below.</div></div>' +
        (ids.length > 1 ? '<details class="nl-nall"><summary>All nets on the pick list (' + ids.length + ')</summary><div class="pa-todo">' + ids.map(function (n) { return '<button type="button" class="act pa-todo-b" data-pa-net="' + n.id + '"><span><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n).replace('x', ' × ')) + '</span><span><b>' + left[n.id] + '</b> · ' + esc(pickBox(n)) + '</span></button>'; }).join('') + '</div></details>' : '');
    }
    return '<div class="pa-step">Or tap a net on the pick list</div><div class="pa-todo">' + ids.map(function (n) { return '<button type="button" class="act pa-todo-b" data-pa-net="' + n.id + '"><span><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n).replace('x', ' × ')) + '</span><span><b>' + left[n.id] + '</b> · ' + esc(pickBox(n)) + '</span></button>'; }).join('') + '</div>';
  }
  function stepIt(b, d, min) { var i = b.parentNode.querySelector('input'); if (!i) return; i.value = Math.max(min, (parseInt(i.value, 10) || 0) + d); i.dispatchEvent(new Event('input', { bubbles: true })); }
  // top of the rack (owner 22 Nov 2026): full boxes of 25 (any number of them) or a part box (any count). OUT can take a part box by its count.
  function topBlock(out, t, only) {
    if (t.box === 0) { // window nets: no box size, every box on top is kept by its count (owner 19 Dec 2026)
      var w = '<div class="pa-top"><div class="pa-top-h"><span>' + (only ? (out ? 'How many did you take?' : 'How many in the box you put on top?') : out ? 'Took it from the top of the rack?' : 'Box full? Put the rest on top of the rack') + '</span>' + tipBtn('TOPWIN') + '</div>' +
        '<div class="pa-top-now">On top now: <b>' + esc(topText(t)) + '</b></div>';
      if (out && t.parts.length) w += '<div class="pa-top-r"><span class="pa-top-l">A whole box<small>tap the one you took</small></span><span class="chips">' + t.parts.map(function (p) { return '<button type="button" class="chip" data-pa-toppart="' + p + '">' + p + '</button>'; }).join('') + '</span></div>';
      return w + '<div class="pa-top-r"><span class="pa-top-l">' + (out ? 'Some nets<small>from a box on top</small>' : 'A box on top<small>count the nets in it</small>') + '</span><input id="paTopQty" type="number" min="1" inputmode="numeric" placeholder="nets" aria-label="' + (out ? 'Nets taken from the top' : 'Nets in the box') + '"><button type="button" class="btn primary" data-pa-topother="1">' + (out ? 'Take off top' : 'Put on top') + '</button></div></div>';
    }
    var h = '<div class="pa-top"><div class="pa-top-h"><span>' + (out ? 'Took it from the top of the rack?' : 'Box full? Put the rest on top of the rack') + '</span>' + tipBtn('TOP') + '</div>' +
      '<div class="pa-top-now">On top now: <b>' + esc(topText(t)) + '</b></div>' +
      '<div class="pa-top-r"><span class="pa-top-l">Full boxes<small>' + TOP_BOX + ' nets each</small></span><span class="stepper"><button type="button" data-st="-1" aria-label="One less">−</button><input id="paTopN" type="number" min="1" inputmode="numeric" value="1" aria-label="Full boxes"><button type="button" data-st="1" aria-label="One more">+</button></span><button type="button" class="btn primary" data-pa-topfull="1">' + (out ? 'Take off top' : 'Put on top') + '</button></div>';
    if (out && t.parts.length) h += '<div class="pa-top-r"><span class="pa-top-l">Part box<small>tap the one you took</small></span><span class="chips">' + t.parts.map(function (p) { return '<button type="button" class="chip" data-pa-toppart="' + p + '">' + p + '</button>'; }).join('') + '</span></div>';
    return h + '<div class="pa-top-r"><span class="pa-top-l">' + (out ? 'Some nets<small>from a box on top</small>' : 'Part box<small>nets in a box that is not full</small>') + '</span><input id="paTopQty" type="number" min="1" inputmode="numeric" placeholder="nets" aria-label="' + (out ? 'Nets taken from the top' : 'Nets in the part box') + '"><button type="button" class="btn primary" data-pa-topother="1">' + (out ? 'Take off top' : 'Put on top') + '</button></div></div>';
  }
  function paChoose(n, box) {
    addRecent(n);
    sess.pa.net = n.id; sess.pa.size = null; sess.pa.box = box || (paOut() ? outBox(n) : paBox(n)); sess.await = 'paqty'; sess.net = n;
    if (n.pick === FLOOR2) fb((paOut() ? 'Take the ' + esc(netLabel(n)) + ' nets from the <b>' : 'Put the ' + esc(netLabel(n)) + ' nets on the <b>') + esc(topWhere(n)) + '</b>, then type how many.', 'ok');
    else fb((paOut() ? 'Take the ' + esc(netLabel(n)) + ' nets out of <b>' : 'Put the ' + esc(netLabel(n)) + ' nets in <b>') + esc(sess.pa.box) + '</b>, then tap how many.', 'ok');
    paDraw(); showOnPhone('adjust');
  }
  function paScan(code, box, list) { // scanning the shelf is optional: it confirms the box, or picks the net from the shelf
    if (code === FLOOR2) { fb(sess.pa && sess.pa.net ? 'For the top of the rack, use <b>Full box on top</b> or type how many are in the box.' : 'First type the size of the net in your hand.', 'warn'); paDraw(); return; }
    if (BY_ID[code] && !box) { paChoose(BY_ID[code], null); return; } // a net's own label fills in the size and colour
    if (!box) { fb('That is not a shelf label.', 'bad'); paDraw(); return; }
    var n = sess.pa && sess.pa.net && BY_ID[sess.pa.net];
    if (n && homeOf(n).indexOf(code) >= 0) { sess.pa.box = code; fb('✓ Right box: <b>' + esc(code) + '</b>. Now tap how many you ' + (paOut() ? 'took out.' : 'put in.'), 'ok'); paDraw(); return; }
    if (n) { fb('<b>Wrong box.</b> ' + esc(code) + ' is for ' + esc(list.length > 1 ? list[0].size + ' (3 bins)' : netLabel(list[0])) + '. ' + esc(netLabel(n)) + ' goes in <b>' + esc(sess.pa.box) + '</b>.', 'bad'); paDraw(); return; }
    if (list.length === 1) { paChoose(list[0], code); return; }
    sess.pa.size = list[0].size; paDraw(); fb(esc(code) + ' is a 3-bin box for ' + esc(list[0].size) + '. Tap the color.', 'ok');
  }
  // ---------- IN / OUT: q nets into or out of the box, or on top of the rack ----------
  // kind: 'box' (q nets), 'full' (q full boxes on top), 'part' (IN: a part box of q nets; OUT: q nets from a box on top), 'partbox' (OUT: the part box of q)
  var ODD_BOX = 60, ODD_TOP = 1000; // "Are you sure?" above these (never a limit): more than 2 full boxes' worth in a shelf box (60 if not known), or 1000 nets on top in one go
  function oddBox(q, cap) { return q > (cap ? 2 * cap : ODD_BOX) ? '<b>' + q + '</b> is a lot for one box' + (cap ? ' (a full box holds ' + cap + ')' : '') + '.' : ''; }
  function partsOps(list, ops) { var p = list.slice(); (ops.del || []).forEach(function (x) { var i = p.indexOf(x); if (i >= 0) p.splice(i, 1); }); return p.concat(ops.add || []); }
  function paAdd(q, kind, src) {
    var n = BY_ID[sess.pa.net]; if (!n || !(q > 0)) return;
    kind = kind || 'box';
    if (paOut()) { paTake(q, kind); return; }
    if (kind === 'box' && !src && inAsk(n, q)) return; // owner 2 Dec 2026: from the top, new stock, or a work order?
    if (src === 'top') { paMoveTop(n, sess.pa.box, q); return; }
    if (kind === 'partbox') kind = 'part';
    var top = kind !== 'box', loc = top ? FLOOR2 : sess.pa.box, nets = kind === 'full' ? q * TOP_BOX : q, cap = top ? 0 : boxCap(loc, n.id), was = counted(loc, n.id);
    var t0 = topOf(n.id), t1 = topSplit(t0.q + (top ? nets : 0), t0.kept.concat(kind === 'part' ? [q] : []), t0.box);
    var warn = kind === 'box' ? oddBox(nets, cap) : kind === 'full' ? (nets >= ODD_TOP ? '<b>' + q + ' full boxes</b> is ' + nets + ' nets.' : '') : (t0.box && q >= TOP_BOX ? 'A part box has fewer than ' + TOP_BOX + ' nets. <b>' + q + '</b> is a full box or more.' : !t0.box ? oddBox(q, 0) : '');
    check({ title: 'IN · ' + netLabel(n), what: top ? (kind === 'full' ? q + ' full box' + (q > 1 ? 'es' : '') + ' (' + nets + ' nets) on top of the rack' : 'a part box of ' + q + ' on top of the rack') : nets + ' into box ' + loc,
      rows: [[top ? 'Top of rack' : 'Box ' + loc, top ? topText(t0) : was, top ? topText(t1) : was + nets], ['Total in stock', onHand(n.id), onHand(n.id) + nets]],
      warn: warn, sure: kind === 'full' ? q + ' full boxes' : String(q) }, function () { paPut(n, loc, nets, kind === 'part' ? q : 0, kind === 'full' ? q : 0); });
  }
  // IN into a rack box (owner 2 Dec 2026): where did the nets come from? Asked only when there is more than one place they can come
  // from: the top of the racks (nets move, the total stays), new stock (the total goes up), or a work order (scan its net label).
  function woRackWait(id) { // nets of this size and colour packed and waiting for rack-in, or at Packing
    var r = 0, p = 0; woOpen().forEach(function (o) { if (woApart(o.purpose)) return; woNetList(o).forEach(function (x) { if (woNetId(o, x) !== id) return; var nx = woNext(x, o); if (nx && nx.act === 'RACKIN') r++; else if (x.step === WO_RACK - 1) p++; }); });
    return { rack: r, packing: p };
  }
  function inAsk(n, q) {
    if (!sheetV16()) return false;
    var t = topOf(n.id), w = woRackWait(n.id), adj = document.getElementById('adjust');
    if (!adj || (!t.q && !w.rack && !w.packing)) return false;
    sess.await = 'insrc'; paint();
    adj.innerHTML = '<div class="pa pa-card"><div class="pa-net"><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n).replace('x', ' × ')) + '<span class="pa-tot">+' + q + ' into ' + esc(sess.pa.box) + '</span></div>' +
      '<div class="pa-step">Where are these ' + q + ' nets from? ' + tipBtn('INSRC') + '</div><div class="acts-g insrc">' +
      (t.q ? '<button type="button" class="act" data-src="top"' + (t.q < q ? ' disabled' : '') + '>From the top of the racks<small>On top: ' + esc(topText(t)) + (t.q < q ? ' · not enough' : '') + '</small></button>' : '') +
      '<button type="button" class="act" data-src="new">New stock<small>Adds ' + q + ' to the total</small></button>' +
      (w.rack || w.packing ? '<button type="button" class="act" data-src="wo">From a work order<small>' + (w.rack ? w.rack + ' packed, waiting for the rack' : w.packing + ' at Packing') + '</small></button>' : '') +
      '<button type="button" class="act ghost" data-src="">Back</button></div></div>';
    fb('Where are these nets from? Tap one.', 'ok'); showOnPhone('adjust');
    adj.onclick = function (e) {
      var b = e.target.closest('[data-src]'); if (!b || b.disabled) return; e.stopPropagation(); var k = b.dataset.src;
      sess.await = 'paqty';
      if (!k) { paDraw(); return; }
      if (k === 'wo') { sess.pa = { net: null, box: null, size: null, last: n.id }; sess.await = 'pasize'; paDraw(); fb('Work order nets: scan the <b>net label</b> (WOMQD…) on each net. The app shows the box, then scan the box. That puts it in stock.', 'ok'); return; }
      paAdd(q, 'box', k);
      if (!TOUCH) refocus();
    };
    return true;
  }
  function topTakeOps(t0, q) { // which boxes on top a take of q nets uses: a part box of that count, full boxes, or a box opened
    var ops = { add: [], del: [] }, r = q % TOP_BOX, f = (q - r) / TOP_BOX, pp = t0.parts.slice().sort(function (a, b) { return a - b; });
    if (pp.indexOf(q) >= 0) { ops.del = [q]; return ops; }
    if (!t0.box) { var bg = pp.filter(function (p) { return p > q; })[0]; if (bg) { ops.del = [bg]; ops.add = [bg - q]; } return ops; } // windows: that box gets smaller
    if (f > t0.full) return ops; // more than the full boxes: the numbers fit themselves
    if (!r) return ops;
    var big = pp.filter(function (p) { return p > r; })[0];
    if (pp.indexOf(r) >= 0) ops.del = [r]; else if (big) { ops.del = [big]; ops.add = [big - r]; } else if (t0.full > f) ops.add = [TOP_BOX - r];
    return ops;
  }
  function paMoveTop(n, loc, q) { // IN from the top of the racks: the box goes up, the top goes down, the total stays the same
    var t0 = topOf(n.id), ops = topTakeOps(t0, q), t1 = topSplit(Math.max(0, t0.q - q), partsOps(t0.kept, ops), t0.box), was = counted(loc, n.id);
    check({ title: 'IN · ' + netLabel(n), what: q + ' from the top of the racks into box ' + loc, rows: [['Box ' + loc, was, was + q], ['Top of rack', topText(t0), topText(t1)], ['Total in stock', onHand(n.id), onHand(n.id)]], warn: oddBox(q, boxCap(loc, n.id)), sure: String(q) }, function () {
      var bk = countKey(loc, n.id), prev = clone(S.shelf[bk] || null), own = BOXES[loc] && BOXES[loc].kind === 'own', pbx = isEmpty(loc) ? snapBoxes([loc]) : {};
      S.shelf[bk] = { box: loc, net: n.id, qty: was + q, at: now(), by: sess.emp };
      var tk = countKey(FLOOR2, n.id), tr = S.shelf[tk]; if (tr) { tr.qty = Math.max(0, Number(tr.qty) - q); tr.parts = fitParts(partsOps(t0.kept, ops), tr.qty); tr.at = now(); tr.by = sess.emp; }
      if (isEmpty(loc)) setBox(loc, { state: 'full', net: own ? n.id : '', wo: '', made: null });
      var ev = addLog({ type: 'MOVE', who: sess.emp, net: n.id, qty: q, from: FLOOR2, loc: loc, boxNet: own ? n.id : '', partAdd: ops.add, partDel: ops.del, note: 'IN from the top of the racks: ' + q + ' into ' + loc + ' (top now ' + topText(topOf(n.id)) + ', ' + onHand(n.id) + ' in total)' });
      var pa = {}; pa[bk] = { add: q, drop: !prev }; pa[tk] = { add: -q, drop: false }; var tp = {}; tp[n.id] = { add: ops.del, del: ops.add };
      remember(ev, { stock: {}, putAdd: pa, boxes: pbx, topParts: tp }); save();
      fb('Moved <b>' + q + '</b> ' + esc(netLabel(n)) + ' from the top into <b>' + esc(loc) + '</b>. Now ' + (was + q) + ' there; on top ' + esc(topText(topOf(n.id))) + '. Total stays ' + onHand(n.id) + '. <b>Next net:</b> type its size.', 'ok');
      sess.pa = { net: null, box: null, size: null, last: n.id }; sess.await = 'pasize'; sess.net = null;
      paDraw();
    });
  }
  function paPut(n, loc, q, part, fullN) { // IN saved: stock and the box (or top) go up now
    var top = loc === FLOOR2, key = countKey(loc, n.id), prev = clone(S.shelf[key] || null), was = prev ? Number(prev.qty) : 0, tot = was + q;
    var own = !top && BOXES[loc] && BOXES[loc].kind === 'own', pbx = !top && isEmpty(loc) ? snapBoxes([loc]) : {}, st = {}; st[n.id] = -q;
    S.shelf[key] = { box: loc, net: n.id, qty: tot, at: now(), by: sess.emp };
    if (top) S.shelf[key].parts = fitParts(prev ? prev.parts : [], was).concat(part ? [part] : []);
    S.stock[n.id] = onHand(n.id) + q;
    if (!top && isEmpty(loc)) setBox(loc, { state: 'full', net: own ? n.id : '', wo: '', made: null });
    var what = top ? (fullN ? fullN + ' full box' + (fullN > 1 ? 'es' : '') + ' (' + q + ')' : 'part box ' + part) : '+' + q;
    var ev = addLog({ type: 'BOXADD', who: sess.emp, net: n.id, qty: q, loc: loc, boxNet: own ? n.id : '', partAdd: part ? [part] : undefined, note: 'Put away ' + what + (top ? ' on top' : '') + ' (now ' + (top ? topText(topOf(n.id)) : tot) + ' there, ' + onHand(n.id) + ' in total)' });
    var pa = {}; pa[key] = { add: q, drop: !prev }; var tp = {}; if (part) tp[n.id] = { add: [], del: [part] };
    remember(ev, { stock: st, putAdd: pa, boxes: pbx, topParts: tp }); save();
    var cap = top ? 0 : boxCap(loc, n.id), over = cap && tot > cap;
    fb('Added <b>' + (fullN ? fullN + ' full box' + (fullN > 1 ? 'es' : '') + ' (' + q + ')' : q) + '</b> ' + esc(netLabel(n)) + ' → <b>' + esc(top ? 'top of the rack' : loc) + '</b>. Now ' + (top ? esc(topText(topOf(n.id))) : tot) + ' there, ' + onHand(n.id) + ' in stock.' + (over ? ' The box has more than a full box (' + cap + '): that is fine, the next ones can go on top.' : '') + ' <b>Next net:</b> type its size.', 'ok');
    sess.pa = { net: null, box: null, size: null, last: n.id }; sess.await = 'pasize'; sess.net = null;
    paDraw();
  }
  function paTake(q, kind) { // OUT: check first, then the nets come out (stock goes down at once, except nets on a pick list)
    var n = BY_ID[sess.pa.net], top = kind !== 'box', loc = top ? FLOOR2 : sess.pa.box, t0 = topOf(n.id), ops = { add: [], del: [] }, nets = kind === 'full' ? q * TOP_BOX : q, warn = '';
    var known = !!S.shelf[countKey(loc, n.id)], have = counted(loc, n.id);
    if (kind === 'full' && q > t0.full) warn = 'The app has <b>' + t0.full + '</b> full box' + (t0.full === 1 ? '' : 'es') + ' of this net on top.';
    if (kind === 'partbox') ops.del = [q];
    if (kind === 'part') { // nets from a box on top: that part box gets smaller, or a full box is opened
      var pp = t0.parts.slice().sort(function (a, b) { return a - b; }), big = pp.filter(function (p) { return p > q; })[0];
      if (pp.indexOf(q) >= 0) ops.del = [q]; else if (big) { ops.del = [big]; ops.add = [big - q]; } else if (t0.full && q < TOP_BOX) ops.add = [TOP_BOX - q];
    }
    var bxd = Math.min(boxedLeft(n.id), nets), offBox = nets - bxd; // nets of a list already taken off the box at Final do not come off it again
    if (!warn && top && offBox > t0.q) warn = 'The app has only <b>' + t0.q + '</b> nets of this net on top.';
    if (!warn && !top && known && offBox > have) warn = 'The app has only <b>' + have + '</b> in this box.';
    if (!warn && nets >= ODD_TOP) warn = '<b>' + nets + '</b> nets is a lot to take out in one go.';
    var listed = Math.min(pickLeft(n.id), nets);
    if (nets - listed > onHand(n.id)) { fb('Only <b>' + onHand(n.id) + '</b> ' + esc(netLabel(n)) + ' in stock. Check the number, or ask the manager to count it.', 'bad'); return; }
    var t1 = offBox ? topSplit(Math.max(0, t0.q - offBox), partsOps(t0.kept, ops), t0.box) : t0;
    check({ title: 'OUT · ' + netLabel(n), what: kind === 'full' ? q + ' full box' + (q > 1 ? 'es' : '') + ' (' + nets + ' nets) off the top of the rack' : kind === 'partbox' ? 'the part box of ' + q + ' off the top of the rack' : top ? q + ' nets off the top of the rack' : q + ' out of box ' + loc,
      rows: [[top ? 'Top of rack' : 'Box ' + loc, top ? topText(t0) : (known ? have : '—'), top ? topText(t1) : (known ? Math.max(0, have - offBox) : '—')], ['Total in stock', onHand(n.id), onHand(n.id) - (nets - listed)]],
      notes: (listed ? [listed + ' ' + (listed === 1 ? 'is' : 'are') + ' on the pick list: already off stock, this only ticks the list.'] : []).concat(!top && known && offBox > 0 && have - offBox <= 0 ? ['Box ' + loc + ' will be empty.'] : []),
      empty: !top && known && offBox > 0 && have - offBox <= 0, warn: warn, sure: kind === 'full' ? q + ' full boxes' : String(q) }, function () { paOutSave(n, loc, nets, top ? ops : null, kind, q); });
  }
  function paOutSave(n, loc, nets, ops, kind, q) {
    var top = loc === FLOOR2, said = kind === 'full' ? q + ' full box' + (q > 1 ? 'es' : '') + ' (' + nets + ')' : kind === 'partbox' ? 'the part box of ' + q : String(nets);
    var r = outNets(n, nets, loc, function (k) { return 'OUT −' + k + ' from ' + (top ? 'top of rack' + (kind === 'full' ? ' (' + q + ' full)' : kind === 'partbox' ? ' (part box ' + q + ')' : '') : loc); }, ops);
    if (r.err) { fb('Only <b>' + r.err + '</b> ' + esc(netLabel(n)) + ' in stock. Check the number, or ask the manager to count it.', 'bad'); return; }
    var left = counted(loc, n.id), warn = onHand(n.id) <= n.refillAt;
    fb('Took out <b>' + said + '</b> ' + esc(netLabel(n)) + ' from <b>' + esc(top ? 'top of the rack' : loc) + '</b>. ' + pickSaid(r) + (S.shelf[countKey(loc, n.id)] ? (top ? 'On top now: ' + esc(topText(topOf(n.id))) : left + ' left there') + ', ' : '') + onHand(n.id) + ' in stock.' + (warn ? ' <b>Running low.</b>' : '') + ' <b>Next net:</b> type its size.', warn ? 'warn' : 'ok');
    sess.pa = { net: null, box: null, size: null, last: n.id, skip: (sess.pa || {}).skip }; sess.await = 'pasize'; sess.net = null;
    paDraw();
  }
  // ---------- pick lists (Code.gs version 9, numbered lists and "don't remove" version 11) ----------
  // The manager presses Final on a pick list. Yes: the whole list leaves stock at once, and when a picker then takes those
  // nets out (OUT), the app only ticks the list and takes them off the box: stock never goes down twice.
  // No (owner 23 Nov 2026): the list is still made and numbered, stock stays; the pickers' OUT takes the nets off stock and ticks it.
  // Many lists a day: each has a number for that day (#1, #2 ...) with its date and time.
  var PICK_V = 9, PICK2_V = 11;
  function allPicks() { return Object.keys(S.picks || {}).map(function (k) { return S.picks[k]; }).filter(function (p) { return p.state !== 'undone'; }).sort(function (a, b) { return (a.created || '') < (b.created || '') ? -1 : 1; }); }
  function openPicks() { return allPicks().filter(function (p) { return p.state !== 'done' && p.off !== false; }); } // off stock at Final
  function keptPicks() { return allPicks().filter(function (p) { return p.state !== 'done' && p.off === false; }); } // stock comes off at OUT
  function pickLeft(id) { return openPicks().reduce(function (a, p) { var l = p.lines[id]; return a + (l ? Math.max(0, l.qty - l.picked) : 0); }, 0); }
  // lists made final with version 11 also took the nets off the boxes at Final (owner 23 Nov 2026: "remove" means everything
  // goes down at once). For those, a picker's OUT only ticks the list. Older lists still take the nets off the box at OUT.
  function boxedLeft(id) { return openPicks().reduce(function (a, p) { var l = p.lines[id]; return a + (l && p.boxed ? Math.max(0, l.qty - l.picked) : 0); }, 0); }
  function takeFromBoxes(n, q) { // which boxes the nets of a final list come off: pick box, backups, then the top of the racks
    var out = [], rest = q;
    homeOf(n).concat([FLOOR2]).forEach(function (c) { if (rest <= 0) return; var k = Math.min(counted(c, n.id), rest); if (k > 0) { out.push([c, k]); rest -= k; } });
    return out;
  }
  function keptLeft(id) { return keptPicks().reduce(function (a, p) { var l = p.lines[id]; return a + (l ? Math.max(0, l.qty - l.picked) : 0); }, 0); }
  function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
  function pickNo(p) { // the list's number for its day: from the sheet, or its place among that day's lists
    if (p.no) return p.no;
    var day = allPicks().filter(function (x) { return sameDay(x.created, p.created); });
    return Math.max(1, day.indexOf(p) + 1 + day.filter(function (x) { return x.no; }).reduce(function (a, x) { return Math.max(a, x.no); }, 0) - day.filter(function (x) { return x.no; }).length);
  }
  function nextPickNo() { return allPicks().filter(function (p) { return isToday(p.created); }).reduce(function (a, p) { return Math.max(a, pickNo(p)); }, 0) + 1; }
  function whenText(iso) { var d = new Date(iso); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  function pickTitle(p) { return 'Pick list #' + pickNo(p) + ' · ' + whenText(p.created); }
  function pickTick(list, id, d) {
    var p = (S.picks || {})[list]; if (!p || !p.lines[id]) return;
    p.lines[id].picked = Math.max(0, p.lines[id].picked + d);
    p.state = Object.keys(p.lines).every(function (k) { return p.lines[k].picked >= p.lines[k].qty; }) ? 'done' : 'open';
  }
  function pickNote(n) { // the line on the OUT card
    var left = pickLeft(n.id), kept = keptLeft(n.id);
    if (left) return '<div class="pa-pick">✓ On the pick list: <b>' + left + '</b> to pick. Already off stock' + (boxedLeft(n.id) ? ' and off the box' : '') + ': your number only ticks the list.</div>';
    if (kept) return '<div class="pa-pick">✓ On the pick list: <b>' + kept + '</b> to pick.</div>';
    return allPicks().some(function (p) { return p.state !== 'done'; }) ? '<div class="pa-pick no">Not on the pick list. This takes it off stock.</div>' : '';
  }
  function outNets(n, q, loc, note, top) { // returns { picked, rest } or { err: nets in stock }. top = part box changes on top of the rack
    var parts = [], rest = q;
    openPicks().forEach(function (p) { var l = p.lines[n.id]; if (!l || rest <= 0) return; var k = Math.min(Math.max(0, l.qty - l.picked), rest); if (k > 0) { parts.push({ list: p.id, q: k }); rest -= k; } });
    var before = onHand(n.id); if (rest > before) return { err: String(before) };
    var where = loc === FLOOR2 ? 'top of rack' : loc, pk = {}, kept = [], r2 = rest;
    keptPicks().forEach(function (p) { var l = p.lines[n.id]; if (!l || r2 <= 0) return; var k = Math.min(Math.max(0, l.qty - l.picked), r2); if (k > 0) { kept.push({ list: p.id, q: k }); r2 -= k; } });
    var boxedQ = 0; parts.forEach(function (x) { x.boxed = !!(S.picks[x.list] || {}).boxed; if (x.boxed) boxedQ += x.q; });
    var evs = parts.map(function (x) { var e = { type: 'PICKED', who: sess.emp, list: x.list, net: n.id, qty: x.q, note: 'Pick list ' + x.list + ': picked ' + x.q + ' from ' + where + (x.boxed ? ' (already off the box)' : '') }; if (!x.boxed) e.loc = loc; return e; });
    kept.forEach(function (x) { evs.push({ type: 'PICKED', who: sess.emp, list: x.list, net: n.id, qty: x.q, note: 'Pick list ' + x.list + ': picked ' + x.q + ' from ' + where + ' (off stock with this OUT)' }); }); // no box: the OUT takes it off
    parts = parts.concat(kept);
    if (rest) evs.push({ type: 'OUT', who: sess.emp, net: n.id, qty: rest, loc: loc, note: note(rest) });
    var ops = top && q > boxedQ && ((top.add || []).length || (top.del || []).length) ? top : null;
    if (ops) { evs[evs.length - 1].partAdd = ops.add; evs[evs.length - 1].partDel = ops.del; } // Code.gs applies them after the nets come off the top
    parts.forEach(function (x) { pickTick(x.list, n.id, x.q); pk[x.list + '|' + n.id] = x.q; });
    if (rest) S.stock[n.id] = before - rest;
    var ev = null; evs.forEach(function (e) { ev = addLog(e); });
    var key = countKey(FLOOR2, n.id), tr = S.shelf[key], keptBefore = loc === FLOOR2 && tr ? fitParts(tr.parts, Number(tr.qty) || 0) : null;
    var sa = q > boxedQ ? shelfAdd(loc, n.id, -(q - boxedQ), true) : null, spa = {}; if (sa && sa.add) spa[sa.key] = sa;
    var tp = {};
    if (keptBefore && S.shelf[key]) { S.shelf[key].parts = fitParts(ops ? partsOps(keptBefore, ops) : keptBefore, Number(S.shelf[key].qty) || 0); tp[n.id] = { add: keptBefore, del: S.shelf[key].parts }; }
    var st = {}; if (rest) st[n.id] = rest;
    remember(ev, { stock: st, putAdd: spa, picks: pk, topParts: tp }); save();
    return { picked: q - rest, rest: rest, kept: rest - r2 };
  }
  function outToday(id) { // nets that left stock today: picks, FBA, pick lists made final (from the sheet when it has version 9)
    var n = S.outToday ? Number(S.outToday[id]) || 0 : 0;
    S.log.forEach(function (e) { // from the sheet: only what this phone did since the last refresh; without it: the log
      if (!isToday(e.t) || isUndone(e) || (S.outToday && !(S.outAt && e.t > S.outAt))) return;
      if ((e.type === 'OUT' || e.type === 'FBA') && e.net === id) n += Number(e.qty) || 0;
      if (e.type === 'PICKLIST' && !e.keep) (e.lines || []).forEach(function (l) { if (l.net === id) n += Number(l.qty) || 0; });
    });
    return n;
  }
  function pickSaid(r) { return r.picked ? '<b>' + r.picked + ' ticked off the pick list</b> (already off stock). ' + (r.rest ? r.rest + ' more taken off stock. ' : '') : r.kept ? '<b>' + r.kept + ' ticked off the pick list.</b> ' : ''; }
  // ---------- (box count continued) ----------
  function boxCounted(code) { return BOXES[code].nets.every(function (id) { return S.counts[countKey(code, id)]; }); }
  function countProgress() {
    var codes = Object.keys(BOXES), done = codes.filter(boxCounted).length;
    var floor = Object.keys(S.counts).filter(function (k) { return k.indexOf(FLOOR2 + '|') === 0; }).length;
    return { done: done, total: codes.length, floor: floor };
  }
  function countProgressText() { var p = countProgress(); return p.done + ' of ' + p.total + ' boxes counted' + (p.floor ? ', ' + p.floor + ' nets counted on top of the racks' : '') + '.'; }
  function doBoxCount(code, box, list) {
    if (code === FLOOR2) { chooseFloorNet(); return; }
    if (!box) { fb('In box recount, scan a shelf label, or <b>TOP</b> for the top of the racks.', 'bad'); return; }
    if (window.ArmorXCam) window.ArmorXCam.close();
    sess.bc = { loc: code, nets: list.map(function (n) { return n.id; }), i: 0 };
    askBoxQty('');
  }
  function chooseFloorNet() {
    if (window.ArmorXCam) window.ArmorXCam.close();
    sess.bc = null; sess.await = 'bcnet'; paint();
    var adj = document.getElementById('adjust'), sizes = Array.from(new Set(NETS.map(function (n) { return n.size; })));
    adj.innerHTML = '<div class="qtyrow"><label class="f">Size<select id="bcSize">' + sizes.map(function (s) { return '<option value="' + esc(s) + '">' + esc(szText(s)) + '</option>'; }).join('') + '</select></label>' +
      COLORS.map(function (c) { return '<button type="button" class="btn colorbtn" data-col="' + c + '"><span class="sw sw-' + c + '"></span>' + c + '</button>'; }).join('') + '</div>';
    fb('<b>Top of racks.</b> Pick the size and tap the color, then count its boxes on top of the racks (door nets: full boxes of ' + TOP_BOX + ' and part boxes; window nets: each box by its count).', 'ok');
    adj.querySelectorAll('[data-col]').forEach(function (b) { b.onclick = function (e) {
      e.stopPropagation(); var sz = document.getElementById('bcSize').value, n = NETS.filter(function (x) { return x.size === sz && x.color === b.dataset.col; })[0];
      if (!n) { toast('That size has no ' + b.dataset.col + ' net.'); return; }
      adj.innerHTML = ''; sess.bc = { loc: FLOOR2, nets: [n.id], i: 0 }; askBoxQty(''); if (!TOUCH) refocus();
    }; });
  }
  function askBoxQty(before) {
    var bc = sess.bc, n = BY_ID[bc.nets[bc.i]], prev = S.counts[countKey(bc.loc, n.id)], bx = BOXES[bc.loc];
    sess.net = n; sess.loc = bc.loc; sess.await = bc.loc === FLOOR2 ? 'bctop' : 'bcqty';
    fb(before + '<code>' + esc(bc.loc === FLOOR2 ? 'TOP' : bc.loc) + '</code> · ' + (bx ? (bx.role === 'pick' ? 'PICK' : 'BACKUP') + ' · ' : 'top of racks · ') + '<b>' + esc(netLabel(n)) + '</b>. ' +
      (prev ? 'Already counted: <b>' + (bc.loc === FLOOR2 ? esc(topText(topSplit(prev.qty, prev.parts, topBox(n)))) : prev.qty) + '</b> by ' + esc(wname(prev.by)) + '. A new count replaces it.' : 'Count the nets and type the number.'), 'ok');
    paint();
    if (bc.loc !== FLOOR2) { showOnPhone('qbar'); return; }
    var adj = document.getElementById('adjust'), t = prev ? topSplit(prev.qty, prev.parts, topBox(n)) : { full: 0, parts: [], box: topBox(n) };
    adj.innerHTML = '<div class="pa-card">' + topForm('bt', t) + '<div class="cfm-b"><button type="button" class="act cfm-yes" id="btSave">Save count</button><button type="button" class="act ghost" data-q="CMD-CANCEL" id="btNo">Cancel</button></div></div>';
    var f = topFormWire('bt');
    document.getElementById('btNo').onclick = function (e) { e.stopPropagation(); handle('CMD-CANCEL'); };
    document.getElementById('btSave').onclick = function (e) { e.stopPropagation(); var v = f.read(); recordBoxCount(v.q, v.parts); };
    showOnPhone('adjust');
  }
  function recordBoxCount(q, parts) {
    var bc = sess.bc, n = BY_ID[bc.nets[bc.i]], bx = BOXES[bc.loc], top = bc.loc === FLOOR2;
    if (top && parts === undefined) { fb('For the top of the racks, type the full boxes and part boxes below, then tap <b>Save count</b>.', 'warn'); return; }
    var key = countKey(bc.loc, n.id), prev = clone(S.counts[key] || null), t = top ? topSplit(q, parts, topBox(n)) : null, cap = bx ? boxCap(bc.loc, n.id) : 0;
    var appNow = top ? topText(topOf(n.id)) : (S.shelf[key] ? counted(bc.loc, n.id) : '—');
    check({ title: 'Box recount · ' + netLabel(n), what: (top ? 'Top of racks' : 'Box ' + bc.loc) + ': you counted ' + (top ? topText(t) : q),
      rows: [['App has now', appNow, top ? topText(t) : q]], notes: ['Stock changes only when the manager applies the recount on the Stock page.'],
      warn: top ? (q >= ODD_TOP * 5 ? '<b>' + q + '</b> nets on top of the racks.' : '') : oddBox(q, cap), sure: String(q) }, function () {
      var pc = {}; pc[key] = prev;
      S.counts[key] = { box: bc.loc, net: n.id, qty: q, at: now(), by: sess.emp }; if (top) S.counts[key].parts = t.kept;
      remember(addLog({ type: 'BOXCOUNT', who: sess.emp, net: n.id, qty: q, loc: bc.loc, parts: top ? t.kept : undefined, note: 'Box recount' + (top ? ': ' + topText(t) : '') + (prev ? ' (replaces ' + prev.qty + ')' : '') }), { counts: pc });
      save();
      var said = 'Saved <b>' + esc(n.color) + ' ' + q + '</b>. ';
      bc.i++;
      if (bc.i < bc.nets.length) { askBoxQty(said); return; }
      sess.bc = null; sess.await = null; sess.net = null; var adj = document.getElementById('adjust'); if (adj) adj.innerHTML = '';
      fb((bc.nets.length > 1 ? said : '') + '<b>' + esc(top ? netLabel(n) + ' on top of the racks' : bc.loc) + ': ' + esc(top ? topText(t) : String(q)) + '</b> counted. ' + countProgressText() + ' Scan the next ' + (top ? 'shelf label or TOP' : 'shelf label') + '.', 'ok');
      paint();
    }, function () { askBoxQty('Not saved. '); });
  }
  // full boxes + part boxes on top of the racks, as a small form (box recount on TOP, and the manager's change on the Rack map)
  function topForm(p, t) {
    var win = t.box === 0;
    return '<div class="topf" id="' + p + '" data-box="' + (win ? 0 : TOP_BOX) + '"><div class="pa-top-r"' + (win ? ' hidden' : '') + '><span class="pa-top-l">Full boxes<small>' + TOP_BOX + ' nets each</small></span><span class="stepper"><button type="button" data-st="-1" aria-label="One less">−</button><input id="' + p + 'Full" type="number" min="0" inputmode="numeric" value="' + (t.full || 0) + '" aria-label="Full boxes"><button type="button" data-st="1" aria-label="One more">+</button></span></div>' +
      '<div class="pa-top-r"><span class="pa-top-l">' + (win ? 'Boxes on top' : 'Part boxes') + '<small>tap × to take one off</small></span><span class="chips" id="' + p + 'Chips" data-parts="' + esc(JSON.stringify(t.parts || [])) + '"></span></div>' +
      '<div class="pa-top-r"><span class="pa-top-l">' + (win ? 'Add a box' : 'Add a part box') + '<small>nets in it</small></span><input id="' + p + 'Add" type="number" min="1" inputmode="numeric" placeholder="nets" aria-label="Nets in the part box"><button type="button" class="btn" id="' + p + 'AddB">Add</button></div>' +
      '<div class="topf-sum" id="' + p + 'Sum"></div></div>';
  }
  function topFormWire(p, onChange) {
    var root = document.getElementById(p), chips = document.getElementById(p + 'Chips'), parts = JSON.parse(chips.dataset.parts || '[]');
    function read() { var full = Math.max(0, parseInt(document.getElementById(p + 'Full').value, 10) || 0); return { full: full, parts: parts.slice(), q: full * TOP_BOX + sum(parts) }; }
    function draw() {
      chips.innerHTML = parts.map(function (x, i) { return '<button type="button" class="chip on" data-rm="' + i + '" aria-label="Take off part box ' + x + '">' + x + ' <i>×</i></button>'; }).join('') || '<span class="muted small">none</span>';
      var v = read(); document.getElementById(p + 'Sum').innerHTML = '= <b>' + v.q + '</b> nets' + (v.full || v.parts.length ? ' (' + esc(topText(topSplit(v.q, v.parts, Number(root.dataset.box)), true)) + ')' : '');
      if (onChange) onChange(v);
    }
    function add() { var i = document.getElementById(p + 'Add'), v = parseInt(i.value, 10); if (!(v > 0)) { toast('Type how many nets are in the part box.'); return; } parts.push(v); i.value = ''; draw(); }
    root.onclick = function (e) {
      var b = e.target.closest('[data-st],[data-rm],#' + p + 'AddB'); if (!b) return; e.stopPropagation();
      if (b.dataset.st) stepIt(b, +b.dataset.st, 0); else if (b.dataset.rm != null) { parts.splice(+b.dataset.rm, 1); draw(); } else add();
    };
    document.getElementById(p + 'Full').oninput = draw;
    document.getElementById(p + 'Add').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } };
    draw();
    return { read: read };
  }

  // ---------- stock ----------
  function walkKey(n) { return n.pick === FLOOR2 ? (n.side || '') + '-C9-R0' : n.pick; } // a top-only net sorts after the boxes of its side
  function walkSorted() { return NETS.slice().sort(function (a, b) { return sideOrder(walkKey(a), walkKey(b)) || (winRank(a.size) && winRank(b.size) ? rankCmp(winRank(a.size), winRank(b.size)) : 0) || COLORS.indexOf(a.color) - COLORS.indexOf(b.color); }); }
  var xlOpen = false; // the Excel card on the Stock page stays open once opened
  var stockF = 'low'; // Stock page filter (owner 2 Dec 2026): all, low (or out), out, not in a box. Laptops (owner 6 Dec 2026): starts on Low or out
  var stockMax = 100;
  function viewStock() {
    h('<div class="row" style="justify-content:space-between;align-items:flex-end"><h2>Stock</h2><div class="row" style="align-items:flex-end">' + typeSelect('sType', 'stockType') + '<label class="f">Search size, color or rack<input id="q" placeholder="e.g. 210x100, Grey, AR-C1"></label><button class="btn" id="cntPrint">Print count sheet</button><button class="btn primary" id="cntMode">Enter counts</button></div></div>' +
      woApartCard() + '<div class="card" id="bcCard"></div>' +
      '<div class="card" id="mvCard" hidden></div>' +
      '<details class="card xl-fold" id="xlFold"' + (xlOpen ? ' open' : '') + '><summary><b>Excel: download and upload</b></summary><div id="xlCard"></div></details>' +
      '<div class="row st-f">' + [['low', 'Low or out'], ['out', 'Out'], ['nobox', 'Not in a box'], ['all', 'All']].map(function (f) { return '<button type="button" class="btn' + (stockF === f[0] ? ' primary' : '') + '" data-stf="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '<span class="small muted" id="stN"></span></div>' +
      '<div class="note small" id="cntHelp" hidden>Count mode. Type what you counted in the boxes and on top of the racks. Only rows you fill in are saved, as COUNT scans with your name. Leave a row empty to keep it as it is. If any count is different from the system, pick a reason before saving.</div>' +
      '<div class="tablewrap tw-fit"><table class="st-tbl"><thead id="th"></thead><tbody id="tb"></tbody></table></div><div class="row sticky-bar" id="cntBar" hidden style="justify-content:flex-end;align-items:flex-end;margin-top:8px"><span class="small muted" id="cntMsg"></span>' + reasonSelect('cntWhy') + '<button class="btn" id="cntCancel">Cancel</button><button class="btn primary" id="cntSave">Save counts</button></div>');
    var counting = false;
    function draw() {
      var q = document.getElementById('q').value.trim().toLowerCase();
      var stt = typeNow('stockType'), list = walkSorted().filter(function (n) { return typeHas(stt, n) && netVisible(n) && (!n.topOnly || onHand(n.id) > 0 || stockF === 'all' && !n.offRack) && (!q || (n.size + ' ' + szText(n.size) + ' ' + n.color + ' ' + n.home + ' ' + (n.skus || '')).toLowerCase().indexOf(q) >= 0) && (counting || stockF === 'all' || (stockF === 'nobox' ? onHand(n.id) - inBoxes(n.id) - topOf(n.id).q > 0 : stockF === 'out' ? status(n) === 'out' : status(n) !== 'ok')); });
      var sn = document.getElementById('stN'); if (sn) sn.textContent = list.length + ' nets';
      var sells = NETS.some(function (n) { return n.perDay > 0; }); // no sales numbers loaded: the two columns stay hidden
      document.getElementById('th').innerHTML = counting ? '<tr><th>Pick box</th><th>Net</th><th>In system</th><th>Counted in boxes</th><th>Counted on top</th><th>New total</th></tr>'
        : '<tr><th>Net</th><th>Rack location</th><th>In total</th><th>Rack space ' + tipBtn('STKSPACE') + '</th><th>Refill at ' + tipBtn('STKREFILL') + '</th>' + (sells ? '<th>Sells / day</th><th>Days left</th>' : '') + '<th>Status</th><th>Amazon SKUs</th></tr>';
      var all = list.length; list = list.slice(0, stockMax); // long lists fold (owner 19 Dec 2026): first 100, then "Show more"
      document.getElementById('tb').innerHTML = list.map(function (n) {
        var oh = onHand(n.id), st = status(n), days = n.perDay ? Math.floor(oh / n.perDay) : '—';
        if (counting) return '<tr data-id="' + n.id + '"><td><code>' + esc(n.pick) + '</code></td><td><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) + (n.kind === 'bin' ? ' <span class="small muted">(3 bins)</span>' : '') + '</td><td>' + oh + '</td><td><input class="cin" data-k="r" type="number" min="0" inputmode="numeric"></td><td><input class="cin" data-k="f" type="number" min="0" inputmode="numeric"></td><td class="tot muted">—</td></tr>';
        return '<tr><td><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) + '</td><td class="wrap"><code>' + esc(n.home) + '</code></td><td><b>' + oh + '</b></td><td>' + (n.cap || '—') + '</td><td>' + (n.topOnly ? '—' : n.refillAt) + '</td>' + (sells ? '<td>' + (n.perDay || '—') + '</td><td>' + days + '</td>' : '') + '<td><span class="pill ' + (st === 'out' ? 'p-bad">Out' : st === 'low' ? 'p-warn">Low' : 'p-ok">OK') + '</span></td><td class="muted small wrap st-sku">' + esc(n.skus) + '</td></tr>';
      }).join('') + (all > list.length ? '<tr><td colspan="9"><button type="button" class="btn" id="stMore">Show 100 more</button> <span class="small muted">' + (all - list.length) + ' more nets. Or search above.</span></td></tr>' : '') || '<tr><td colspan="9" class="muted">' + (q ? 'No net matches.' : stockF === 'all' ? 'No nets.' : 'None. Tap <b>All</b> to see every net.') + '</td></tr>';
      var sm = document.getElementById('stMore'); if (sm) sm.onclick = function () { stockMax += 100; draw(); };
      if (counting) app.querySelectorAll('#tb tr').forEach(function (tr) {
        tr.querySelectorAll('.cin').forEach(function (inp) { inp.oninput = function () {
          var r = tr.querySelector('[data-k=r]').value, f = tr.querySelector('[data-k=f]').value;
          tr.querySelector('.tot').textContent = (r === '' && f === '') ? '—' : (Number(r || 0) + Number(f || 0));
        }; });
      });
    }
    var xf = document.getElementById('xlFold'); xf.ontoggle = function () { xlOpen = xf.open; };
    app.querySelectorAll('[data-stf]').forEach(function (b) { b.onclick = function () { stockF = b.dataset.stf; app.querySelectorAll('[data-stf]').forEach(function (x) { x.classList.toggle('primary', x === b); }); draw(); }; });
    function setMode(on) { counting = on; ['cntHelp', 'cntBar'].forEach(function (id) { document.getElementById(id).hidden = !on; }); document.getElementById('cntMode').hidden = on; draw(); }
    document.getElementById('cntMode').onclick = function () { setMode(true); };
    document.getElementById('cntCancel').onclick = function () { setMode(false); };
    document.getElementById('cntSave').onclick = function () {
      var who = sess.emp || S.settings.me || 'MANAGER', k = 0, rows = [];
      app.querySelectorAll('#tb tr[data-id]').forEach(function (tr) {
        var r = tr.querySelector('[data-k=r]').value, f = tr.querySelector('[data-k=f]').value;
        if (r === '' && f === '') return;
        rows.push({ n: BY_ID[tr.dataset.id], r: Number(r || 0), f: Number(f || 0) });
      });
      var changed = rows.filter(function (x) { return x.r + x.f !== onHand(x.n.id); }).length, why = readReason('cntWhy');
      if (changed && why === null) { document.getElementById('cntMsg').textContent = changed + ' counts are different from the system. Pick a reason first.'; return; }
      rows.forEach(function (x) {
        var n = x.n, before = onHand(n.id), tot = x.r + x.f, diff = tot !== before;
        S.stock[n.id] = tot; k++;
        addLog({ type: 'COUNT', who: who, net: n.id, qty: tot, loc: n.pick, reason: diff ? why : '', note: 'Count sheet: boxes ' + x.r + ' + top ' + x.f + ' (was ' + before + ')' + (diff ? ' · reason: ' + why : ' · matches') });
      });
      save(); toast(k ? k + ' counts saved.' : 'Nothing filled in.'); setMode(false);
    };
    document.getElementById('cntPrint').onclick = function () {
      var t = document.createElement('div'); t.className = 'sheet';
      var ct = typeNow('stockType');
      t.innerHTML = '<h3>ArmorX ' + esc(typeWord(ct, true).toLowerCase()) + ' count sheet · ' + esc(new Date().toLocaleDateString()) + ' · counted by ____________</h3><table><thead><tr><th>Pick box</th><th>Net</th><th>Other boxes</th><th>In boxes</th><th>On top</th><th>Total</th></tr></thead><tbody>' +
        walkSorted().filter(function (n) { return typeHas(ct, n) && netVisible(n) && (!n.topOnly || onHand(n.id) > 0); }).map(function (n) { return '<tr><td>' + esc(n.pick) + '</td><td>' + esc(netLabel(n)) + (n.kind === 'bin' ? ' (bin)' : '') + '</td><td>' + esc((n.backups || []).join(' ')) + '</td><td></td><td></td><td></td></tr>'; }).join('') + '</tbody></table>';
      printLabels([t], 'A4P');
    };
    document.getElementById('q').oninput = function () { stockMax = 100; draw(); }; draw();
    typeWire('sType', 'stockType', function () { stockMax = 100; viewStock(); });
    drawBoxCount(false);
    drawMoves();
    drawExcel();
  }
  // Rack change (22 Nov 2026, one colour per box): box numbers still kept under a box that no longer holds that net.
  // After the nets are carried to their new box, a manager moves the numbers in one go. The total of each net stays the same.
  function oldBoxRows() {
    return Object.keys(S.shelf).map(function (k) { return S.shelf[k]; }).filter(function (r) {
      var b = BOXES[r.box], n = BY_ID[r.net]; return n && r.box !== FLOOR2 && Number(r.qty) > 0 && !(b && b.nets.indexOf(r.net) >= 0);
    }).map(function (r) { var n = BY_ID[r.net]; return { from: r.box, n: n, q: Number(r.qty), to: (window.LAYOUT_MOVES || {})[r.box + '|' + r.net] || n.pick }; })
      .sort(function (a, b) { return sideOrder(a.from, b.from); });
  }
  function drawMoves() {
    var el = document.getElementById('mvCard'); if (!el) return;
    var rows = oldBoxRows(); el.hidden = !rows.length || !can('Manager'); if (el.hidden) return;
    el.innerHTML = '<h3>Rack change: move box numbers</h3><div class="small">These nets are still counted in a box they no longer belong to. Carry them to their new box first, then press <b>Move numbers</b>. Totals do not change.</div>' +
      '<div class="tablewrap"><table><thead><tr><th>Net</th><th>Old box</th><th>Nets</th><th>New box</th></tr></thead><tbody>' +
      rows.map(function (x) { return '<tr><td><span class="sw sw-' + x.n.color + '"></span>' + esc(netLabel(x.n)) + '</td><td><code>' + esc(x.from) + '</code></td><td><b>' + x.q + '</b></td><td><code>' + esc(x.to === FLOOR2 ? 'TOP (top of racks)' : x.to) + '</code></td></tr>'; }).join('') +
      '</tbody></table></div><div class="row" style="justify-content:flex-end"><span class="small" id="mvMsg"></span><button class="btn primary" id="mvGo">Move numbers</button></div>';
    document.getElementById('mvGo').onclick = function () {
      if (!sheetV8()) { document.getElementById('mvMsg').textContent = 'Needs the Google Sheet script version ' + BOXQTY_V + '.'; return; }
      rows.forEach(function (x) {
        setBoxQty(x.to, x.n.id, counted(x.to, x.n.id) + x.q, 'Rack change', '', { noUndo: true }); // add to the new box first, so the total never dips
        setBoxQty(x.from, x.n.id, 0, 'Rack change', '', { noUndo: true, keepState: true });
      });
      S.undo = null; save(); toast(rows.length + ' box numbers moved.'); route();
    };
  }
  function reasonSelect(id) {
    return '<label class="f">Reason for changes<select id="' + id + '"><option value="">— pick a reason —</option>' + COUNT_REASONS.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Details (for Other)<input id="' + id + 'Txt" maxlength="80"></label>';
  }
  function readReason(id) { // null = not given
    var v = document.getElementById(id).value, t = document.getElementById(id + 'Txt').value.trim();
    if (!v) return null;
    if (v === 'Other') return t ? 'Other: ' + t : null;
    return t ? v + ': ' + t : v;
  }
  // box count review: per net, every home box counted -> new total = boxes + top of racks
  function countRows() {
    return walkSorted().map(function (n) {
      var homes = homeOf(n), got = homes.filter(function (c) { return S.counts[countKey(c, n.id)]; }), fl = S.counts[countKey(FLOOR2, n.id)];
      var racks = got.reduce(function (a, c) { return a + Number(S.counts[countKey(c, n.id)].qty); }, 0), floor = fl ? Number(fl.qty) : 0;
      return { n: n, racks: racks, floor: floor, fl: !!fl, total: racks + floor, missing: homes.filter(function (c) { return got.indexOf(c) < 0; }), any: got.length > 0 || !!fl };
    });
  }
  function drawBoxCount(open) {
    var el = document.getElementById('bcCard'); if (!el) return;
    var p = countProgress(), rows = countRows().filter(function (x) { return x.any; });
    var ready = rows.filter(function (x) { return !x.missing.length; }), part = rows.filter(function (x) { return x.missing.length; });
    var diff = ready.filter(function (x) { return x.total !== onHand(x.n.id); });
    var left = Object.keys(BOXES).filter(function (c) { return !boxCounted(c); }).sort(sideOrder);
    el.innerHTML = '<div class="row" style="justify-content:space-between;align-items:center"><h3>Box recount ' + tipBtn('RECOUNT') + '</h3>' + (rows.length ? '<button class="btn" id="bcOpen">' + (open ? 'Hide' : 'Review and apply') + '</button>' : '') + '</div>' +
      '<div class="small">' + (rows.length ? '<b>' + p.done + ' of ' + p.total + '</b> boxes counted' + (p.floor ? ', ' + p.floor + ' nets on top of the racks' : '') + '. Counts change stock only when you press Apply.' : 'No box recounts yet. On a phone: Scan station → <b>Box recount</b> (managers), scan each shelf label and type how many are in it. Scan <b>TOP</b> for the top of the racks.') + '</div>' +
      (open ? '<details class="small"' + (left.length && left.length <= 40 ? ' open' : '') + '><summary>' + left.length + ' boxes not counted yet</summary><div class="mono">' + (left.map(esc).join(' ') || 'none') + '</div></details>' +
        '<div class="tablewrap"><table><thead><tr><th>Net</th><th>In system</th><th>Boxes</th><th>On top</th><th>New total</th><th>Change</th><th></th></tr></thead><tbody>' +
        ready.map(function (x) { var d = x.total - onHand(x.n.id), fc = S.counts[countKey(FLOOR2, x.n.id)]; return '<tr><td><span class="sw sw-' + x.n.color + '"></span>' + esc(netLabel(x.n)) + '</td><td>' + onHand(x.n.id) + '</td><td>' + x.racks + '</td><td>' + (x.fl ? x.floor + (fc && x.floor ? ' <span class="small muted">' + esc(topText(topSplit(x.floor, fc.parts), true)) + '</span>' : '') : '<span class="muted">not counted = 0</span>') + '</td><td><b>' + x.total + '</b></td><td>' + (d ? '<b>' + (d > 0 ? '+' : '') + d + '</b>' : '<span class="muted">same</span>') + '</td><td>' + rmBtn(x.n) + '</td></tr>'; }).join('') +
        (part.length ? '<tr><td colspan="7" class="small"><b>Not applied yet (' + part.length + ' nets), boxes still to count:</b> ' + part.map(function (x) { return esc(netLabel(x.n)) + ' <code>' + esc(x.missing.join(' ')) + '</code> ' + rmBtn(x.n); }).join(' · ') + '</td></tr>' : '') +
        '</tbody></table></div><div class="small muted">A net is applied when all its boxes are counted. Its count on top of the racks is added if one was entered, otherwise it counts as 0 on top. Boxes counted 0 are marked empty and go on the refill list. Part-full boxes are fine: the app keeps one total per net.</div>' +
        '<div class="row" style="justify-content:flex-end;align-items:flex-end"><span class="small muted" id="bcMsg"></span>' + (diff.length ? reasonSelect('bcWhy') : '') + '<button class="btn primary" id="bcApply"' + (ready.length ? '' : ' disabled') + '>Apply ' + ready.length + ' counts</button></div>' : '');
    var ob = document.getElementById('bcOpen'); if (ob) ob.onclick = function () { drawBoxCount(!open); };
    el.querySelectorAll('[data-bcrm]').forEach(function (b) { b.onclick = function () { // owner 2 Dec 2026: drop one net's waiting counts before Apply
      var n = BY_ID[b.dataset.bcrm], msg = document.getElementById('bcMsg');
      if (sheetOn() && !sheetV16()) { msg.textContent = 'Removing a count needs the Google Sheet script version ' + PICK3_V + '. Scan that box again with the right number.'; return; }
      var keys = Object.keys(S.counts).filter(function (k) { return S.counts[k].net === n.id; });
      askSure(msg, { what: 'Remove the waiting recount of <b>' + esc(netLabel(n)) + '</b> (' + keys.map(function (k) { var c = S.counts[k]; return (c.box === FLOOR2 ? 'top' : c.box) + ': ' + c.qty; }).join(', ') + ')? Stock does not change.', reasons: ['Counted wrong', 'Test'], acts: [['rm', 'Remove', true]] }, function (k, reason) {
        keys.forEach(function (k) { delete S.counts[k]; });
        addLog({ type: 'COUNTDROP', who: sess.emp, net: n.id, keys: keys, reason: reason, note: 'Box recount removed: ' + netLabel(n) + ' · reason: ' + reason });
        S.undo = null; save(); toast('Recount of ' + netLabel(n) + ' removed.'); drawBoxCount(true);
      });
    }; });
    var ab = document.getElementById('bcApply'); if (ab) ab.onclick = function () { applyBoxCount(ready, diff.length ? readReason('bcWhy') : '', diff.length); };
  }
  function rmBtn(n) { return '<button type="button" class="linkbtn" data-bcrm="' + n.id + '">Remove</button>'; }
  function applyBoxCount(ready, why, ndiff) {
    var msg = document.getElementById('bcMsg'), who = sess.emp || S.settings.me;
    if (!who) { msg.textContent = 'Sign in first, so the counts carry your name.'; return; }
    if (sheetOn() && !sheetNew()) { msg.textContent = OLD_SHEET + 'use the count sheet.'; return; }
    if (ndiff && why === null) { msg.textContent = ndiff + ' nets are different from the system. Pick a reason first.'; return; }
    var used = [], boxes = {};
    ready.forEach(function (x) {
      var n = x.n, before = onHand(n.id), d = x.total !== before;
      S.stock[n.id] = x.total;
      addLog({ type: 'COUNT', who: who, net: n.id, qty: x.total, loc: n.pick, reason: d ? why : '', note: 'Box recount: boxes ' + x.racks + ' + top ' + x.floor + ' (was ' + before + ')' + (d ? ' · reason: ' + why : ' · matches') });
      homeOf(n).forEach(function (c) { used.push(countKey(c, n.id)); boxes[c] = 1; });
      if (x.fl) used.push(countKey(FLOOR2, n.id));
    });
    Object.keys(boxes).sort(sideOrder).forEach(function (c) { // counted boxes: 0 = empty (refill list), more = has nets
      if (!boxCounted(c)) return;
      var sum = BOXES[c].nets.reduce(function (a, id) { return a + Number(S.counts[countKey(c, id)].qty); }, 0);
      if (sum === 0 && !isEmpty(c)) { S.boxes[c] = { state: 'empty', at: now(), by: who }; addLog({ type: 'EMPTY', who: who, loc: c, note: 'Box recount: empty' }); }
      else if (sum > 0 && isEmpty(c)) { var own = BOXES[c].kind === 'own' ? BOXES[c].nets[0] : ''; S.boxes[c] = { state: 'full', net: own, wo: '', made: null, at: now(), by: who }; addLog({ type: 'BOXSET', who: who, net: own, loc: c, state: 'full', note: 'Box recount: ' + sum + ' nets in box' }); }
    });
    used.forEach(function (k) { var c = S.counts[k]; if (c) { S.shelf[k] = { box: c.box, net: c.net, qty: Number(c.qty) || 0, at: now(), by: who }; if (c.box === FLOOR2) S.shelf[k].parts = fitParts(c.parts, Number(c.qty) || 0); } delete S.counts[k]; }); // the counted number is now the box's number
    addLog({ type: 'COUNTDONE', who: who, keys: used, note: 'Box recount applied: ' + ready.length + ' nets' + (why ? ' · reason: ' + why : '') });
    S.undo = null; save(); toast(ready.length + ' counts applied.'); route();
  }

  // ---------- Excel: download the inventory (one row per net and box, plus top of racks), edit, upload ----------
  var XL_COLS = ['Net ID', 'Size', 'Color', 'Box', 'Box type', 'In box', 'Net total now', 'Not in a box', 'Top as boxes'];
  function xlRows() {
    var rows = [];
    walkSorted().forEach(function (n) {
      if (!netVisible(n) || (n.offRack && !onHand(n.id) && !counted(FLOOR2, n.id))) return;
      var nb = Math.max(0, onHand(n.id) - inBoxes(n.id) - counted(FLOOR2, n.id));
      homeOf(n).concat([FLOOR2]).forEach(function (c) {
        rows.push([n.id, szText(n.size), n.color, c, c === FLOOR2 ? 'top of racks' : (BOXES[c].role === 'pick' ? 'pick' : 'backup') + (BOXES[c].kind === 'bin' ? ' (3 bins)' : ''), counted(c, n.id), onHand(n.id), nb, c === FLOOR2 ? topText(topOf(n.id)) : '']);
      });
    });
    return rows;
  }
  // a tiny .xlsx writer (no packages): one sheet, plain cells, zip without compression
  var CRC = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {
    var enc = new TextEncoder(), parts = [], cd = [], off = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; } function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = enc.encode(f[1]), c = crc32(data);
      var head = [].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(c), u32(data.length), u32(data.length), u16(name.length), u16(0));
      parts.push(new Uint8Array(head), name, data);
      cd.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(c), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off))), name);
      off += head.length + name.length + data.length;
    });
    var cdLen = cd.reduce(function (a, x) { return a + x.length; }, 0);
    return new Blob(parts.concat(cd, [new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdLen), u32(off), u16(0)))]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function xmlEsc(v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function colName(i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function xlsx(rows) {
    var sheet = rows.map(function (row, ri) { return '<row r="' + (ri + 1) + '">' + row.map(function (v, ci) { var ref = colName(ci) + (ri + 1);
      return typeof v === 'number' ? '<c r="' + ref + '"><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr"' + (ri === 0 ? ' s="1"' : '') + '><is><t>' + xmlEsc(v) + '</t></is></c>'; }).join('') + '</row>'; }).join('');
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inventory" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
      ['xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>' + sheet + '</sheetData></worksheet>']
    ]);
  }
  // reading an .xlsx (from Excel or Google Sheets) or a .csv back in
  function unzip(buf) {
    var d = new DataView(buf), u8 = new Uint8Array(buf), e = buf.byteLength - 22;
    while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return Promise.reject(new Error('not an Excel file'));
    var n = d.getUint16(e + 10, true), p = d.getUint32(e + 16, true), out = {}, jobs = [], dec = new TextDecoder();
    for (var i = 0; i < n; i++) {
      var meth = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), el = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
      var name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
      if (!/^xl\/(worksheets\/sheet\d+|sharedStrings|workbook)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(name)) continue;
      var start = lo + 30 + d.getUint16(lo + 26, true) + d.getUint16(lo + 28, true), raw = u8.subarray(start, start + size);
      jobs.push((function (name, meth, raw) {
        if (meth === 0) { out[name] = dec.decode(raw); return Promise.resolve(); }
        if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('this browser cannot open .xlsx files; save the file as CSV and upload that'));
        return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text().then(function (t) { out[name] = t; });
      })(name, meth, raw));
    }
    return Promise.all(jobs).then(function () { return out; });
  }
  function xlsxRows(files) {
    var X = function (t) { return new DOMParser().parseFromString(t, 'application/xml'); }, ss = [];
    if (files['xl/sharedStrings.xml']) Array.prototype.forEach.call(X(files['xl/sharedStrings.xml']).getElementsByTagName('si'), function (si) { ss.push(Array.prototype.map.call(si.getElementsByTagName('t'), function (t) { return t.textContent; }).join('')); });
    var first = 'xl/worksheets/sheet1.xml';
    if (files['xl/workbook.xml'] && files['xl/_rels/workbook.xml.rels']) { // the first sheet in the workbook, whatever its file name
      var sh = X(files['xl/workbook.xml']).getElementsByTagName('sheet')[0], rid = sh && (sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
      Array.prototype.forEach.call(X(files['xl/_rels/workbook.xml.rels']).getElementsByTagName('Relationship'), function (rl) { if (rl.getAttribute('Id') === rid) first = 'xl/' + rl.getAttribute('Target').replace(/^\/?xl\//, '').replace(/^\//, ''); });
    }
    var doc = files[first] || files[Object.keys(files).filter(function (k) { return /worksheets\/sheet\d+\.xml$/.test(k); }).sort()[0]];
    if (!doc) throw new Error('no sheet found in the file');
    return Array.prototype.map.call(X(doc).getElementsByTagName('row'), function (row) {
      var out = [];
      Array.prototype.forEach.call(row.getElementsByTagName('c'), function (c) {
        var ref = c.getAttribute('r') || '', col = 0, m = /^([A-Z]+)/.exec(ref);
        if (m) for (var i = 0; i < m[1].length; i++) col = col * 26 + m[1].charCodeAt(i) - 64; col = m ? col - 1 : out.length;
        var t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], val = '';
        if (t === 's') val = ss[Number(v ? v.textContent : -1)] || ''; else if (t === 'inlineStr') val = Array.prototype.map.call(c.getElementsByTagName('t'), function (x) { return x.textContent; }).join(''); else val = v ? v.textContent : '';
        out[col] = val;
      });
      return out;
    });
  }
  function csvRows(text) {
    var rows = [], row = [], cell = '', q = false, sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  // compare the file with what the app has now: changes, and rows that cannot be used (with why)
  function xlCompare(rows) {
    var h = -1, ci = {};
    for (var i = 0; i < Math.min(rows.length, 10); i++) { var low = (rows[i] || []).map(function (v) { return String(v || '').trim().toLowerCase(); }); if (low.indexOf('net id') >= 0 && low.indexOf('box') >= 0 && low.indexOf('in box') >= 0) { h = i; ['net id', 'box', 'in box'].forEach(function (k) { ci[k] = low.indexOf(k); }); break; } }
    if (h < 0) return { error: 'The file needs the columns Net ID, Box and In box (download the inventory first and edit that file).' };
    var changes = [], bad = [], seen = {};
    rows.slice(h + 1).forEach(function (row, j) {
      var line = h + j + 2, id = String(row[ci['net id']] || '').trim(), box = String(row[ci.box] || '').trim().toUpperCase(), raw = String(row[ci['in box']] == null ? '' : row[ci['in box']]).trim();
      if (!id && !box && !raw) return;
      if (box === '2F' || box === 'TOP OF RACKS') box = FLOOR2;
      var n = BY_ID[id] || winNet(id);
      if (!n) { bad.push([line, id || '(empty)', 'unknown Net ID']); return; }
      if (box !== FLOOR2 && homeOf(n).indexOf(box) < 0) { bad.push([line, id + ' ' + box, 'this box is not a home of ' + netLabel(n) + ' (its boxes: ' + homeOf(n).join(', ') + ', or TOP)']); return; }
      if (raw === '') return; // left empty: keep as it is
      if (!/^\d+(\.0+)?$/.test(raw)) { bad.push([line, id + ' ' + box, '"' + raw + '" is not a whole number of nets (0 or more)']); return; }
      var k = countKey(box, id); if (seen[k]) { bad.push([line, id + ' ' + box, 'this net and box is in the file twice']); return; } seen[k] = 1;
      var q = Math.round(Number(raw)), now = counted(box, id);
      if (q !== now) changes.push({ n: n, box: box, from: now, to: q, odd: box === FLOOR2 ? q - now >= ODD_TOP : !!oddBox(q, boxCap(box, id)) });
    });
    return { changes: changes, bad: bad, rows: rows.length - h - 1 };
  }
  function drawExcel(res) {
    var el = document.getElementById('xlCard'); if (!el) return;
    var lu = S.lastUpload;
    el.innerHTML = '<h3>Excel: download and upload the inventory</h3><div class="small">Download gives one row per net and box, plus the top of the racks: <b>In box</b> is the number in that box, <b>Not in a box</b> is stock the app cannot place yet. ' +
      'To correct many numbers: download, change the <b>In box</b> column in Excel, save, and upload the file here. You see every change before anything is saved; the total of each net moves by the same amount.</div>' +
      '<div class="row" style="align-items:flex-end"><button class="btn" id="xlDown">Download Excel</button><label class="btn" style="cursor:pointer">Upload Excel or CSV<input id="xlUp" type="file" accept=".xlsx,.csv,text/csv" hidden></label>' +
      (lu ? '<button class="btn danger" id="xlUndo">Undo last upload (' + esc(lu.id) + ', ' + lu.rows.length + ' changes)</button>' : '') + '</div><div class="small" id="xlMsg"></div><div id="xlPrev"></div>';
    document.getElementById('xlDown').onclick = function () {
      var a = document.createElement('a'); a.href = URL.createObjectURL(xlsx([XL_COLS].concat(xlRows())));
      a.download = 'ArmorX inventory ' + new Date().toISOString().slice(0, 10) + '.xlsx'; a.click();
    };
    document.getElementById('xlUp').onchange = function () {
      var f = this.files[0], msg = document.getElementById('xlMsg'); if (!f) return;
      if (!sheetV8()) { msg.textContent = 'Excel upload needs the Google Sheet script version ' + BOXQTY_V + '. Paste the new Code.gs and deploy it first.'; return; }
      msg.textContent = 'Reading ' + f.name + '…';
      var job = /\.csv$/i.test(f.name) ? f.text().then(csvRows) : f.arrayBuffer().then(unzip).then(xlsxRows);
      job.then(function (rows) { xlPreview(xlCompare(rows), f.name); }).catch(function (e) { msg.textContent = 'Could not read the file: ' + e.message + '.'; });
      this.value = '';
    };
    var ub = document.getElementById('xlUndo'); if (ub) ub.onclick = function () { xlUndo(); };
  }
  function xlPreview(res, name) {
    var msg = document.getElementById('xlMsg'), pv = document.getElementById('xlPrev');
    if (res.error) { msg.textContent = res.error; pv.innerHTML = ''; return; }
    var nets = {}; res.changes.forEach(function (c) { nets[c.n.id] = (nets[c.n.id] || 0) + (c.to - c.from); });
    msg.innerHTML = '<b>' + esc(name) + '</b>: ' + res.rows + ' rows read, <b>' + res.changes.length + '</b> changes' + (res.bad.length ? ', <b>' + res.bad.length + ' rows cannot be used</b> (listed below, nothing saved for them)' : '') + '.';
    pv.innerHTML = (res.changes.length ? '<div class="tablewrap"><table><thead><tr><th>Net</th><th>Box</th><th>Now</th><th>New</th><th>Change</th><th>Net total after</th></tr></thead><tbody>' +
      res.changes.map(function (c) { var d = c.to - c.from; return '<tr' + (c.odd ? ' class="odd"' : '') + '><td><span class="sw sw-' + c.n.color + '"></span>' + esc(netLabel(c.n)) + '</td><td><code>' + esc(c.box === FLOOR2 ? 'TOP' : c.box) + '</code></td><td>' + c.from + '</td><td><b>' + c.to + '</b>' + (c.odd ? ' <span class="pill p-warn">very high, sure?</span>' : '') + '</td><td><b>' + (d > 0 ? '+' : '') + d + '</b></td><td>' + Math.max(0, onHand(c.n.id) + nets[c.n.id]) + ' <span class="muted small">(now ' + onHand(c.n.id) + ')</span></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="small">No numbers are different from the app. Nothing to save.</div>') +
      (res.bad.length ? '<details class="small" open><summary>' + res.bad.length + ' rows cannot be used</summary><div class="tablewrap"><table><thead><tr><th>Line</th><th>Row</th><th>Why</th></tr></thead><tbody>' + res.bad.map(function (b) { return '<tr><td>' + b[0] + '</td><td>' + esc(b[1]) + '</td><td>' + esc(b[2]) + '</td></tr>'; }).join('') + '</tbody></table></div></details>' : '') +
      (res.changes.length ? '<div class="row" style="justify-content:flex-end;align-items:flex-end">' + reasonSelect('xlWhy') + '<button class="btn" id="xlNo">Cancel</button><button class="btn primary" id="xlOk">Save ' + res.changes.length + ' changes</button></div>' : '');
    var no = document.getElementById('xlNo'); if (no) no.onclick = function () { pv.innerHTML = ''; msg.textContent = 'Cancelled. Nothing was changed.'; };
    var ok = document.getElementById('xlOk'); if (ok) ok.onclick = function () {
      var why = readReason('xlWhy'); if (why === null) { msg.textContent = 'Pick a reason for the changes first.'; return; }
      var id = 'UP-' + new Date().toISOString().slice(5, 16).replace(/[-:T]/g, ''), done = [];
      res.changes.forEach(function (c) { setBoxQty(c.box, c.n.id, c.to, why, id); done.push({ loc: c.box, net: c.n.id, from: c.from, to: c.to }); });
      S.lastUpload = { id: id, at: now(), who: sess.emp, rows: done }; S.undo = null; save();
      toast(done.length + ' changes saved from ' + name + '.'); route();
    };
  }
  function xlUndo() { // put back the numbers from before the last upload, where nobody changed them since
    var lu = S.lastUpload, msg = document.getElementById('xlMsg'); if (!lu) return;
    var back = 0, skip = [];
    lu.rows.forEach(function (x) { if (counted(x.loc, x.net) === x.to) { setBoxQty(x.loc, x.net, x.from, 'Undo Excel upload ' + lu.id, lu.id + '-undo'); back++; } else skip.push(netLabel(BY_ID[x.net]) + ' ' + (x.loc === FLOOR2 ? 'TOP' : x.loc)); });
    S.lastUpload = null; save(); route();
    toast(back + ' changes undone.' + (skip.length ? ' ' + skip.length + ' kept, because they changed since: ' + skip.slice(0, 5).join(', ') + (skip.length > 5 ? '…' : '') + '.' : ''));
  }

  // ---------- pick list: paste today's self-ship orders, get them in walking order ----------
  var SKU_MAP = null;
  function skuMap() {
    if (SKU_MAP) return SKU_MAP; SKU_MAP = {};
    NETS.forEach(function (n) { String(n.skus || '').split(',').forEach(function (k) { k = k.trim().toUpperCase(); if (k) { SKU_MAP[k] = n; SKU_MAP['FC-' + k] = n; } }); SKU_MAP[n.id] = n; });
    return SKU_MAP;
  }
  // a pasted line -> { net, qty (null when no number), why }. Doors: SKU, or "200x100 Brown 1". Window and exhaust nets (window racks,
  // phase 2): SKU MQ-120x90-BK (FC- too), or "120x90 Black 2", "3x4 ft White 1". A custom MQW SKU is refused. type: 'Door' or 'Window' only.
  function findNet(line, type) {
    var up = String(line).toUpperCase().replace(/×/g, 'X'), toks = up.split(/[\t,;| ]+/).filter(Boolean), m = skuMap(), n = null, used = {}, why = '';
    for (var i = 0; i < toks.length && !n; i++) {
      if (/^(FC-)?MQW-/.test(toks[i])) { why = 'custom size: send it from Custom size orders'; used[i] = 1; continue; }
      var w = /^(?:FC-)?MQ-(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)-(BK|GR|CR|WH|YW)$/.exec(toks[i]);
      n = m[toks[i]] || (w ? winFrom(w[1], w[2], null, WIN_COL[w[3]]) : null);
      if (n) used[i] = 1;
    }
    var rest = toks.filter(function (t, k) { return !used[k]; }).join(' '), sz = null;
    if (!n && !why) {
      var winWord = /WINDOW|EXHAUST|CREAM|WHITE|YELLOW|\bFT\b|FEET/.test(rest);
      sz = /(\d{3})\s*X\s*(\d{2,3})/.exec(rest); var col = /BLACK|BROWN|GR[AE]Y/.exec(rest);
      if (sz && col && type !== 'Window' && !winWord) { var c = col[0][0] === 'B' ? (col[0] === 'BLACK' ? 'Black' : 'Brown') : 'Grey'; n = NETS.filter(function (x) { return !isWin(x) && x.size === sz[1] + 'x' + sz[2] && x.color === c; })[0] || null; }
      if (!n && type !== 'Door') {
        var wz = /(\d+(?:\.\d+)?)\s*X\s*(\d+(?:\.\d+)?)(\s*(FT|FEET|FOOT)\b)?/.exec(rest);
        var da = wz ? Math.max(Number(wz[1]), Number(wz[2])) + 'x' + Math.min(Number(wz[1]), Number(wz[2])) : '', doorSize = !!wz && Number(wz[1]) > Number(wz[2]) && NETS.some(function (x) { return !isWin(x) && x.size === da; });
        if (wz && (type === 'Window' || winWord || !doorSize)) { var wc = rest.replace(wz[0], ' ').split(/\s+/).map(function (t) { return WIN_WORD[t]; }).filter(Boolean)[0]; n = winFrom(wz[1], wz[2], wz[3] ? true : null, wc); if (n) sz = wz; } // a door size written door-way (bigger first) is a window only when the line says so
      }
    }
    if (n && (type === 'Door' && isWin(n) || type === 'Window' && !isWin(n))) n = null;
    if (n && !netVisible(n)) { n = null; why = 'window racks are not open yet'; }
    var nums = (sz ? rest.replace(sz[0], ' ') : rest).split(/\s+/).filter(function (t) { return /^\d{1,4}$/.test(t); });
    return { net: n, qty: nums.length ? parseInt(nums[nums.length - 1], 10) : null, why: why };
  }
  // owner 22 Nov 2026: pickers pick only from the boxes on the racks, never from the top. So the list compares with the pick box
  // (plus the backup boxes for 210x100), not with the total. A short line gets a warning and a choice; it never blocks the list.
  function rackOf(n) {
    if (n.pick === FLOOR2) return { pick: 0, backup: 0, rack: 0, known: true, top: topOf(n.id), topOnly: true }; // Yellow exhaust, a window size not on the racks
    var pick = counted(n.pick, n.id), bk = (n.backups || []).reduce(function (a, c) { return a + counted(c, n.id); }, 0);
    return { pick: pick, backup: bk, rack: pick + bk, known: homeOf(n).some(function (c) { return !!S.shelf[countKey(c, n.id)]; }), top: topOf(n.id) };
  }
  // walking order (window racks, phase 2): inside room first (OF, PF, QF, round the Q end, QB, PB, OB), then outside A to N; in a side C1 to C6,
  // then the colour (doors: by box, windows: by row). A net kept only on top sorts after the boxes of the side it sits above.
  function pickSide(n) { return n.pick === FLOOR2 ? (n.side || winSideFor(n.size)) : n.pick.slice(0, 2); }
  function pickPlace(n) { return n.pick === FLOOR2 ? pickSide(n) + '-C9-R9' : n.pick; }
  function pickCmp(a, b) {
    var x = pickPlace(a), y = pickPlace(b), p = /^(\w\w)-C(\d)-R(\d)$/, mx = p.exec(x), my = p.exec(y), col = COLORS.indexOf(a.color) - COLORS.indexOf(b.color);
    if (mx && my && mx[1] === my[1] && mx[2] === my[2] && (isWin(a) || isWin(b))) return (isWin(a) && isWin(b) ? rankCmp(winRank(a.size) || [0, 0, 0], winRank(b.size) || [0, 0, 0]) : 0) || col;
    return (x === y ? 0 : sideOrder(x, y)) || col;
  }
  function pickBox(n) { return n.pick === FLOOR2 ? 'Top above ' + pickSide(n) : n.pick; } // where the picker goes
  function retBox(n) { if (!isWin(n) || n.pick === FLOOR2) return ''; var c = n.pick.replace(/-R\d$/, '-R5'); return RETURNS[c] && counted(c, n.id) > 0 ? c : ''; } // the returns box of that size, when it has this colour
  // the printed pick list (A4): the same sheet before Final and for every saved list, any time
  function pickSheet(title, rows) { // rows: [{ n, qty, note (html) }], in walking order
    var units = rows.reduce(function (a, x) { return a + x.qty; }, 0), inside = rows.some(function (x) { return WIN_INSIDE.indexOf(pickSide(x.n)) >= 0; }), sec = '';
    return '<div class="sheet"><h3>' + esc(title) + ' · ' + units + ' nets · picker ____________</h3><table><thead><tr><th>✓</th><th>Box</th><th>Net</th><th>Qty</th><th>In the box</th><th>Note</th></tr></thead><tbody>' +
      rows.map(function (x) {
        var n = x.n, r = rackOf(n), rb = retBox(n), s2 = inside ? (WIN_INSIDE.indexOf(pickSide(n)) >= 0 ? 'Inside room · ' + WIN_INSIDE.join(', ') : 'Outside racks · A to N') : '', head = '';
        if (s2 !== sec) { sec = s2; head = '<tr class="pl-sec"><td colspan="6"><b>' + esc(s2) + '</b></td></tr>'; } // inside and outside: two people can split the list
        return head + '<tr' + (x.drop ? ' class="pl-drop"' : '') + '><td>☐</td><td><b>' + esc(pickBox(n)) + '</b>' + (r.backup ? '<br><small>backups ' + esc(n.backups.join(' ')) + '</small>' : '') + '</td><td><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) + '</td><td><b>' + x.qty + '</b></td><td>' +
          (r.topOnly ? 'top ' + (r.top.q || 0) : r.rack + (r.backup ? ' <small>(' + r.pick + ' + ' + r.backup + ' backup)</small>' : '')) + (rb ? '<br><small>returns ' + esc(rb) + ': ' + counted(rb, n.id) + '</small>' : '') + '</td><td>' + (x.note || '') + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="small">Tap <b>OUT</b> on the scan station, type the size (or scan the shelf), tap the color and how many.</p></div>';
  }
  function pickRows(p) { seeNets(Object.keys(p.lines)); return Object.keys(p.lines).map(function (id) { return BY_ID[id]; }).filter(Boolean).sort(pickCmp); }
  function printPick(p) {
    var el = document.createElement('div');
    el.innerHTML = pickSheet(pickTitle(p), pickRows(p).map(function (n) { var l = p.lines[n.id]; return { n: n, qty: l.qty, note: esc(l.note || '') }; }));
    printLabels([el.firstChild], 'A4P');
  }
  var pickPrefill = null; // lines sent from the Amazon page (Make: From stock) for a new pick list
  function viewPick() {
    // owner 2 Dec 2026: the new list is at the top; the lists below, newest first, folded. Workers see only the lists.
    var mgrP = can('Manager');
    h('<h2>Pick list</h2>' + (mgrP ? '<div class="card pl-new"><h3>New pick list ' + tipBtn('PASTE') + '</h3>' +
      '<textarea id="pIn" rows="5" class="pl-in" placeholder="Paste orders: SKU and quantity&#10;MQDR-210x100-BK\t2&#10;200x100 Brown 1"></textarea>' +
      '<div class="row"><button class="btn primary" id="pGo">Make pick list</button><button class="btn" id="pPrint" hidden>Print</button></div><div id="pOut"></div><div id="pFinal"></div></div>' : '') +
      '<div id="pOpen"></div>');
    if (!mgrP) { drawOpen(); return; }
    var lastNode = null, made = null;
    function lineQty(x) { var c = made.choice[x.n.id]; return Math.max(0, Math.min(x.want, onHand(x.n.id), c === 'cut' ? x.r.rack : c === 'drop' ? 0 : x.want)); }
    // owner 2 Dec 2026: a short line first uses the top of the racks (no choice needed when the top covers it). Still short: a manager
    // can send nets to production from here (25, 50 or any number); the nets the list is short of are "owed".
    function topFor(x) { return Math.min(x.short, x.r.top.q || 0); }
    function stillShort(x) { return x.short - topFor(x); }
    function noteText(x) { // what the Note column says for a line (plain text; saved with the list)
      var c = made.choice[x.n.id], q = lineQty(x), t = topFor(x), s2 = stillShort(x), sent = made.sent[x.n.id];
      if (x.short && x.r.topOnly) return (c === 'drop' ? 'Removed' : t ? 'From the ' + topWhere(x.n) + (s2 ? ', ' + s2 + ' short' : '') : 'Made to order, ' + x.want + ' short') + (sent ? ' · ' + sent + ' sent to production' : ''); // not on the racks
      if (x.short) return (c === 'drop' ? 'Removed' : c === 'cut' ? 'Pick ' + q + ' now, ' + (x.want - q) + ' short' :
        c === 'keep' ? 'Pick ' + x.r.rack + ' from the box' + (t ? ' + ' + t + ' from the top box' : '') + (s2 ? ', ' + s2 + ' short' : '') : '') + (sent ? ' · ' + sent + ' sent to production' : '');
      if (x.want > x.r.pick && x.r.backup) return 'Pick box has ' + x.r.pick + ': swap a backup box down, or pick from it';
      return '';
    }
    function drawList() {
      var rows = made.rows.map(function (n) { var r = rackOf(n), want = made.tot[n.id]; return { n: n, want: want, r: r, short: Math.max(0, want - r.rack) }; });
      var shorts = rows.filter(function (x) { return x.short; }), prodOk = woShortOn(), nl = newLook();
      function canProd(x) { return prodOk && stillShort(x) && !made.sent[x.n.id] && (!isWin(x.n) || woWinOn()); }
      function bulkHtml() { // new look (owner 20 Dec 2026): one choice for every short line; each line can still be changed below
        var np = shorts.filter(canProd).length, all = function (c) { return shorts.every(function (x) { return made.choice[x.n.id] === c || (c === 'cut' && !x.r.rack && made.choice[x.n.id] === 'drop'); }); };
        return '<div class="nl-bulk"><div class="small"><b>For all ' + shorts.length + ' short line' + (shorts.length > 1 ? 's' : '') + ':</b></div><div class="pls-b">' +
          [['keep', 'Keep all'], ['cut', 'Cut all to the box'], ['drop', 'Remove all']].map(function (o) { return '<button type="button" class="btn' + (all(o[0]) ? ' primary' : '') + '" data-pbulk="' + o[0] + '">' + o[1] + '</button>'; }).join('') +
          (np ? '<button type="button" class="btn" data-pbulk="prod">Send all to production</button>' : '') + '</div><div class="small" id="pBulkMsg"></div></div>';
      }
      shorts.forEach(function (x) { if (!stillShort(x) && !made.choice[x.n.id]) made.choice[x.n.id] = 'keep'; }); // the top covers it
      var html = pickSheet('Pick list · not final yet · ' + whenText(now()), rows.map(function (x) {
        var c = made.choice[x.n.id];
        return { n: x.n, qty: x.short && c ? lineQty(x) : x.want, drop: c === 'drop' && x.short, note: x.short && !c ? '<b>' + x.short + ' short</b>' : esc(noteText(x)) };
      }));
      var warn = shorts.length ? '<div class="card pl-short"><h3>' + shorts.length + ' line' + (shorts.length > 1 ? 's are' : ' is') + ' short in the boxes ' + tipBtn('SHORT') + '</h3><div class="small">Pickers take nets only from the boxes on the racks. The top of the racks is used first. You can still make the list final.</div>' + (nl ? bulkHtml() : '') +
        shorts.map(function (x) {
          var n = x.n, c = made.choice[n.id], t = topFor(x), s2 = stillShort(x), stock = onHand(n.id), sent = made.sent[n.id], prodOn = prodOk && (!isWin(n) || woWinOn());
          var why = x.r.topOnly ? 'Wants <b>' + x.want + '</b>. Not on the racks: ' + (t ? '<b>pick ' + t + ' from the ' + esc(topWhere(n)) + '</b>' + (s2 ? ', ' + s2 + ' short.' : '.') + ' On top: ' + esc(topText(x.r.top)) + '.' : 'nothing on the ' + esc(topWhere(n)) + ', <b>made to order</b>.') : 'Wants <b>' + x.want + '</b>, the box' + (x.r.backup ? 'es have' : ' has') + ' <b>' + x.r.rack + '</b>' + (x.r.known ? '' : ' (no box number yet)') + '. ' +
            (!s2 ? '<b>Pick ' + x.r.rack + ' from the box + ' + t + ' from the top box.</b> On top: ' + esc(topText(x.r.top)) + '.' :
              t ? '<b>Pick ' + x.r.rack + ' from the box + ' + t + ' from the top box, ' + s2 + ' short.</b>' : '<b>Pick ' + x.r.rack + ' now, ' + s2 + ' short.</b> Nothing on top of the racks.') +
            (stock < x.want ? ' Only <b>' + stock + '</b> in stock in all.' : '');
          var prod = s2 && prodOn ? '<div class="pls-p"><div class="small"><b>Send to production</b> ' + tipBtn('SHORTPROD') + '</div>' + (sent ? '<div class="small">✓ <b>' + sent + '</b> sent to production. The label printer sees it on Work orders. Sent by mistake? Delete it under <a href="#orders">Labels to print</a>.</div>' :
            '<div class="pls-b"><button type="button" class="btn" data-pprod="' + n.id + '|25">25 (1 box)</button><button type="button" class="btn" data-pprod="' + n.id + '|50">50 (2 boxes)</button>' +
            '<input type="number" class="pls-q" id="pq-' + n.id + '" min="1" max="' + WO_MAX + '" inputmode="numeric" placeholder="Other" aria-label="Other number"><button type="button" class="btn" data-pprod="' + n.id + '|q">Send</button></div>') +
            '<div class="small" data-pprodmsg="' + n.id + '"></div></div>' : '';
          var own = '<div class="pls-b">' + [['keep', t ? 'Use the top box' : 'Keep ' + Math.min(x.want, stock)], ['cut', 'Cut to ' + Math.min(x.r.rack, stock)], ['drop', 'Remove line']].filter(function (o) { return o[0] !== 'cut' || x.r.rack > 0; })
              .map(function (o) { return '<button type="button" class="btn' + (c === o[0] ? ' primary' : '') + '" data-pchoice="' + n.id + '|' + o[0] + '">' + esc(o[1]) + '</button>'; }).join('') + '</div>' + prod;
          var chosen = c ? { keep: t ? 'Use the top box' : 'Keep', cut: 'Cut to the box', drop: 'Removed' }[c] + (sent ? ' · ' + sent + ' sent to production' : '') : 'Not chosen yet';
          return '<div class="pls"><div class="pls-n"><span class="sw sw-' + n.color + '"></span><b>' + esc(netLabel(n)) + '</b> <code>' + esc(pickBox(n)) + '</code>' + (nl ? ' <span class="pill ' + (c ? 'p-ok' : 'p-warn') + '">' + esc(chosen) + '</span>' : '') + '</div><div class="small">' + why + '</div>' +
            (nl ? '<details class="pls-more"><summary>Change this line</summary>' + own + '</details>' : own) + '</div>';
        }).join('') + '</div>' : '';
      document.getElementById('pOut').innerHTML = warn + html + (made.bad.length ? '<div class="note small"><b>Not recognised (' + made.bad.length + '):</b><br>' + made.bad.map(esc).join('<br>') + '</div>' : '');
      lastNode = document.querySelector('#pOut .sheet');
      document.querySelectorAll('[data-pbulk]').forEach(function (b) { b.onclick = function () {
        var c = b.dataset.pbulk;
        if (c !== 'prod') { shorts.forEach(function (x) { made.choice[x.n.id] = c === 'cut' && !x.r.rack ? 'drop' : c; }); drawList(); drawFinal(false); return; }
        var todo = shorts.filter(canProd), m = document.getElementById('pBulkMsg'), go = function () {
          todo.forEach(function (x) { woShortSend(x.n, 25, stillShort(x)); made.sent[x.n.id] = 25; if (!made.choice[x.n.id]) made.choice[x.n.id] = topFor(x) ? 'keep' : x.r.rack > 0 ? 'cut' : 'drop'; });
          toast(todo.length + ' work order line' + (todo.length > 1 ? 's' : '') + ' sent to production, 25 each' + (sheetOn() && !navigator.onLine ? ': they go when the internet is back.' : '.'));
          drawList(); drawFinal(false);
        };
        m.innerHTML = '<div class="cfm light"><div class="cfm-what">Send <b>25</b> each of ' + todo.map(function (x) { return esc(netLabel(x.n)); }).join(', ') + ' to production? Work orders for the rack are made. Labels are printed on Work orders.</div>' +
          '<div class="cfm-b"><button type="button" class="btn primary" data-pbulkyes="1">Yes, send</button><button type="button" class="btn" data-pbulkyes="0">Back</button></div></div>';
        m.querySelectorAll('[data-pbulkyes]').forEach(function (y) { y.onclick = function () { if (y.dataset.pbulkyes === '1') go(); else m.innerHTML = ''; }; });
      }; });
      document.querySelectorAll('[data-pchoice]').forEach(function (b) { b.onclick = function () { var k = b.dataset.pchoice.split('|'); made.choice[k[0]] = k[1]; drawList(); drawFinal(false); }; });
      document.querySelectorAll('[data-pprod]').forEach(function (b) { b.onclick = function () {
        var k = b.dataset.pprod.split('|'), x = rows.filter(function (y) { return y.n.id === k[0]; })[0], msg = document.querySelector('[data-pprodmsg="' + k[0] + '"]');
        var q = k[1] === 'q' ? parseInt(document.getElementById('pq-' + k[0]).value, 10) : +k[1];
        if (!x || !msg) return;
        if (!(q >= 1 && q <= WO_MAX)) { msg.textContent = 'Type how many nets (1 to ' + WO_MAX + ').'; return; }
        var s2 = stillShort(x), go = function () {
          woShortSend(x.n, q, s2);
          made.sent[x.n.id] = q;
          if (!made.choice[x.n.id]) made.choice[x.n.id] = topFor(x) ? 'keep' : x.r.rack > 0 ? 'cut' : 'drop';
          toast(q + ' ' + netLabel(x.n) + ' sent to production' + (sheetOn() && !navigator.onLine ? ': it goes when the internet is back.' : '.'));
          drawList(); drawFinal(false);
        };
        if (!checkOn()) { go(); return; }
        msg.innerHTML = '<div class="cfm light"><div class="cfm-what">Send <b>' + q + '</b> ' + esc(netLabel(x.n)) + ' to production? A work order for the rack is made' + (s2 ? ', with <b>' + Math.min(s2, q) + ' owed</b> to this list' : '') + '. Labels are printed on Work orders.</div>' +
          '<div class="cfm-b"><button type="button" class="btn primary" data-pprodyes="1">Yes, send</button><button type="button" class="btn" data-pprodyes="0">Back</button></div></div>';
        msg.querySelectorAll('[data-pprodyes]').forEach(function (y) { y.onclick = function () { if (y.dataset.pprodyes === '1') go(); else msg.innerHTML = ''; }; });
      }; });
      return rows;
    }
    document.getElementById('pGo').onclick = function () {
      var lines = document.getElementById('pIn').value.split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean), tot = {}, bad = [];
      lines.forEach(function (l) { var r = findNet(l); if (!r.net) { bad.push(l + (r.why ? ' (' + r.why + ')' : '')); return; } tot[r.net.id] = (tot[r.net.id] || 0) + (r.qty || 1); });
      var rows = Object.keys(tot).map(function (id) { return BY_ID[id]; }).sort(pickCmp);
      made = { rows: rows, tot: tot, bad: bad, choice: {}, sent: {} };
      if (!rows.length) { document.getElementById('pOut').innerHTML = bad.length ? '<div class="note small"><b>Not recognised (' + bad.length + '):</b><br>' + bad.map(esc).join('<br>') + '</div>' : ''; made = null; lastNode = null; }
      else drawList();
      document.getElementById('pPrint').hidden = !rows.length;
      drawFinal(false);
    };
    document.getElementById('pPrint').onclick = function () { if (lastNode) printLabels([lastNode.cloneNode(true)], 'A4P'); };
    if (pickPrefill) { document.getElementById('pIn').value = pickPrefill; pickPrefill = null; document.getElementById('pGo').click(); }
    // Final (managers): is the list complete? Yes = take all of it off stock now (pickers' scans only tick it off).
    // No = keep stock as it is (pickers' OUT takes it off). Both make the list, with its number, ready to print.
    function drawFinal(ask) {
      var el = document.getElementById('pFinal'); if (!el) return;
      if (!made || !can('Manager')) { el.innerHTML = ''; return; }
      var lines = made.rows.map(function (n) { var r = rackOf(n), want = made.tot[n.id], x = { n: n, want: want, r: r, short: Math.max(0, want - r.rack) }; x.q = lineQty(x); return x; });
      var open = lines.filter(function (x) { return x.short && !made.choice[x.n.id]; });
      var units = lines.reduce(function (a, x) { return a + x.q; }, 0), short = lines.filter(function (x) { return x.q < x.want && made.choice[x.n.id] !== 'drop' && made.choice[x.n.id] !== 'cut'; });
      el.innerHTML = !ask ? '<div class="card final-bar"><div class="row" style="justify-content:space-between;align-items:center"><div class="small">Is this the whole list? <b>' + units + ' nets</b>' + (open.length ? ' · <b>' + open.length + ' short</b>: choose above' : '') + '</div><div class="row" style="align-items:center"><button class="btn primary" id="pFin">Final</button>' + tipBtn('FINAL') + '</div></div><div class="small" id="pMsg"></div></div>'
        : '<div class="card final-ask"><h3>Remove all these nets from stock now?</h3><div class="small"><b>' + units + '</b> nets of ' + lines.filter(function (x) { return x.q; }).length + ' kinds. <b>Yes:</b> they come off stock now, in one go; pickers then tap <b>OUT</b> as usual and it only ticks the list. <b>No:</b> stock stays as it is; it comes off when pickers tap <b>OUT</b>. Either way the list is saved as <b>Pick list #' + nextPickNo() + '</b>, ready to print.</div>' +
          (short.length ? '<div class="small"><b>Not enough in stock:</b> ' + short.map(function (x) { return esc(netLabel(x.n)) + ' only ' + x.q + ' of ' + x.want; }).join(', ') + '. Only what is in stock goes on the list.</div>' : '') +
          '<div class="row"><button class="btn primary" id="pYes"' + (units ? '' : ' disabled') + '>Yes, remove from stock</button><button class="btn" id="pKeep"' + (units ? '' : ' disabled') + '>No, don\'t remove</button><button class="btn" id="pNo">Back</button></div><div class="small" id="pMsg"></div></div>';
      var f = document.getElementById('pFin'); if (f) f.onclick = function () {
        if (open.length) { document.getElementById('pMsg').innerHTML = '<b>' + open.length + ' short line' + (open.length > 1 ? 's' : '') + ':</b> choose Keep, Cut or Remove for ' + (open.length > 1 ? 'each' : 'it') + ' above first.'; var w = document.querySelector('.pl-short'); if (w && w.scrollIntoView) w.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        drawFinal(true);
      };
      var no = document.getElementById('pNo'); if (no) no.onclick = function () { drawFinal(false); };
      function finalize(off, btn) {
        var need = off ? PICK_V : PICK2_V;
        if (sheetOn() && (S.sheetV || 0) < need) { document.getElementById('pMsg').textContent = 'Needs the Google Sheet script version ' + need + '. Paste the new google-sheet/Code.gs and deploy it first.'; return; }
        btn.disabled = true;
        var d = new Date(), id = 'PL-' + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '-' + Math.random().toString(36).slice(2, 4).toUpperCase();
        var use = lines.filter(function (x) { return x.q > 0; }), no = nextPickNo(), p = { id: id, no: no, created: now(), by: sess.emp, state: 'open', off: off, boxed: off && (!sheetOn() || (S.sheetV || 0) >= PICK2_V), lines: {} };
        use.forEach(function (x) {
          var from = p.boxed ? takeFromBoxes(x.n, x.q) : [];
          if (off) { S.stock[x.n.id] = onHand(x.n.id) - x.q; from.forEach(function (f) { shelfAdd(f[0], x.n.id, -f[1], true); }); }
          p.lines[x.n.id] = { qty: x.q, picked: 0, note: noteText(x), from: from };
        });
        S.picks = S.picks || {}; S.picks[id] = p;
        addLog({ type: 'PICKLIST', who: sess.emp, list: id, no: no, keep: !off, boxes: p.boxed, lines: use.map(function (x) { return { net: x.n.id, netName: netLabel(x.n), qty: x.q, note: p.lines[x.n.id].note, from: p.lines[x.n.id].from }; }), qty: units,
          note: 'Pick list #' + no + ' (' + id + ') final: ' + units + ' nets' + (off ? ' off stock' : ', stock not changed') });
        save(); made = null; lastNode = null;
        toast('Pick list #' + no + ' made: ' + units + ' nets' + (off ? ' taken off stock.' : '. Stock not changed.')); viewPick();
      }
      var yes = document.getElementById('pYes'); if (yes) yes.onclick = function () { finalize(true, yes); };
      var keep = document.getElementById('pKeep'); if (keep) keep.onclick = function () { finalize(false, keep); };
    }
    drawOpen();
  }
  // the lists: today's, plus any older one not picked yet. Print any of them again; picker taps Picking done; manager can undo Final.
  function shownPicks() { return allPicks().filter(function (p) { return isToday(p.created) || p.state !== 'done'; }).reverse(); }
  function pickSum(p) {
    var ids = pickRows(p), all = ids.reduce(function (a, n) { return a + p.lines[n.id].qty; }, 0), got = ids.reduce(function (a, n) { return a + Math.min(p.lines[n.id].picked, p.lines[n.id].qty); }, 0);
    var short = ids.filter(function (n) { return p.lines[n.id].picked < p.lines[n.id].qty; }).map(function (n) { return netLabel(n) + ' ' + (p.lines[n.id].qty - p.lines[n.id].picked); });
    return { ids: ids, all: all, got: got, short: short };
  }
  function doneLine(p) { // the picked confirmation, for information only: no number changes
    var m = pickSum(p);
    if (!p.doneBy) return '<span class="muted">Picking not confirmed yet.</span>';
    return '<b>✓ Picked</b> by ' + esc(wname(p.doneBy)) + ' at ' + esc(whenText(p.doneAt || p.created)) + (p.doneShort && p.doneShort.length ? ' · <b>short:</b> ' + esc(p.doneShort.join(', ')) : m.short.length ? ' · <b>short:</b> ' + esc(m.short.join(', ')) : ' · all ' + m.all + ' nets');
  }
  var PICK3_V = 16; // Code.gs version: Picking done closes a list, a manager deletes a list at any time, undo from the Scan log, IN from the top
  function sheetV16() { return !sheetOn() || (S.sheetV || 0) >= PICK3_V; }
  var plFold = {}; // which lists are open on this screen (tap to open or fold)
  function drawOpen() {
    var el = document.getElementById('pOpen'); if (!el) return;
    var lists = shownPicks(), v11 = !sheetOn() || (S.sheetV || 0) >= PICK2_V, mgr = can('Manager');
    if (!lists.length) { el.innerHTML = mgr ? '' : '<div class="note small">No pick list yet. The manager makes it.</div>'; return; }
    var open = lists.filter(function (p) { return p.state !== 'done' || !p.doneBy; }), done = lists.filter(function (p) { return p.state === 'done' && p.doneBy; }); // a list is finished when it is all picked and the picker said so
    if (open.length && plFold[open[0].id] == null) plFold[open[0].id] = true; // the newest list starts open
    function card(p) {
      var m = pickSum(p), isOpen = !!plFold[p.id];
      return '<details class="card pl-card" data-pl="' + esc(p.id) + '"' + (isOpen ? ' open' : '') + '><summary class="pl-sum"><b>' + esc(pickTitle(p)) + '</b><span class="pl-prog' + (p.state === 'done' ? ' ok' : '') + '">' + (p.state === 'done' ? '✓ all picked' : m.got + ' of ' + m.all + ' picked') + '</span></summary>' +
        '<div class="small muted">' + (p.off === false ? 'stock comes off when picked' : 'off stock at Final') + (p.by ? ' · ' + esc(wname(p.by)) : '') + '</div>' +
        '<div class="small pl-done">' + doneLine(p) + '</div>' +
        '<div class="row pl-acts"><button class="btn" data-plprint="' + esc(p.id) + '">Print</button>' +
        (!p.doneBy && v11 ? '<button class="btn primary" data-pldone="' + esc(p.id) + '">Picking done</button>' : '') +
        (mgr && v11 ? '<button class="btn" data-pldel="' + esc(p.id) + '">Delete list</button>' : '') + '</div>' +
        '<div class="small" data-plmsg="' + esc(p.id) + '"></div>' +
        '<div class="tablewrap"><table><thead><tr><th>Box</th><th>Net</th><th>To pick</th><th>Picked</th><th>Left</th>' + (mgr ? '<th></th>' : '') + '</tr></thead><tbody>' +
        m.ids.map(function (n) { var l = p.lines[n.id], left = Math.max(0, l.qty - l.picked);
          return '<tr' + (left ? '' : ' class="muted"') + '><td><b>' + esc(pickBox(n)) + '</b></td><td><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) + '</td><td>' + l.qty + '</td><td>' + l.picked + '</td><td><b>' + (left || '✓') + '</b></td>' +
            (mgr ? '<td>' + (left ? '<button class="btn" data-plback="' + esc(p.id) + '|' + n.id + '">Not picked…</button>' : '') + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table></div></details>';
    }
    el.innerHTML = (open.length ? '<h3>Open lists (' + open.length + ')</h3>' + open.map(card).join('') : '') +
      (done.length ? '<details class="pl-past"' + (plFold._past ? ' open' : '') + '><summary><h3 style="display:inline">Finished today (' + done.length + ')</h3></summary>' + done.map(card).join('') + '</details>' : '');
    el.querySelectorAll('details.pl-card').forEach(function (d) { d.ontoggle = function () { plFold[d.dataset.pl] = d.open; }; });
    var past = el.querySelector('.pl-past'); if (past) past.ontoggle = function () { plFold._past = past.open; };
    function msgOf(id) { return el.querySelector('[data-plmsg="' + id + '"]'); }
    el.querySelectorAll('[data-plprint]').forEach(function (b) { b.onclick = function () { printPick(S.picks[b.dataset.plprint]); }; });
    el.querySelectorAll('[data-pldone]').forEach(function (b) { b.onclick = function () {
      var p = S.picks[b.dataset.pldone], m = pickSum(p), msg = msgOf(p.id), v16 = sheetV16();
      var go = function (all) {
        var ev = { type: 'PICKDONE', who: sess.emp, list: p.id, qty: m.got, short: all ? [] : m.short, note: pickTitle(p) + ' picked: ' + (all ? m.all + ' of ' + m.all + ' (list closed)' : m.got + ' of ' + m.all + (m.short.length ? ' · short: ' + m.short.join(', ') : '')) };
        if (all && v16) { // close the list: every line picked; a "don't remove" list takes the nets off stock and the boxes now
          ev.all = true; ev.lines = [];
          m.ids.forEach(function (n) { var l = p.lines[n.id], left = Math.max(0, l.qty - l.picked); if (!left) return;
            var from = p.off === false ? takeFromBoxes(n, Math.min(left, onHand(n.id))) : [];
            if (p.off === false) { S.stock[n.id] = Math.max(0, onHand(n.id) - left); from.forEach(function (f) { shelfAdd(f[0], n.id, -f[1], true); }); }
            ev.lines.push({ net: n.id, qty: left, from: from }); l.picked = l.qty; });
          p.state = 'done'; ev.qty = m.all;
        }
        p.doneBy = sess.emp; p.doneAt = now(); p.doneShort = ev.short;
        addLog(ev); S.undo = null; save(); toast(pickTitle(p) + (ev.all ? ': picking done, list closed.' : ': picking done. The manager can see it.')); drawOpen();
      };
      if (!m.short.length) { go(true); return; }
      msg.innerHTML = '<div class="cfm light"><div class="cfm-what"><b>' + (m.all - m.got) + '</b> not ticked with OUT: ' + esc(m.short.join(', ')) + '. Did you pick them all?</div><div class="cfm-b">' +
        (v16 ? '<button type="button" class="btn primary" data-plyes="all">Yes, all picked</button>' : '') + '<button type="button" class="btn' + (v16 ? '' : ' primary') + '" data-plyes="short">Some are missing</button><button type="button" class="btn" data-plyes="0">Back</button></div></div>';
      msg.querySelectorAll('[data-plyes]').forEach(function (y) { y.onclick = function () { var k = y.dataset.plyes; if (k === 'all') go(true); else if (k === 'short') go(false); else msg.innerHTML = ''; }; });
    }; });
    el.querySelectorAll('[data-pldel]').forEach(function (b) { b.onclick = function () {
      var p = S.picks[b.dataset.pldel], m = pickSum(p), msg = msgOf(p.id), v16 = sheetV16();
      if (m.got > 0 && !v16) { msg.innerHTML = 'Pickers have already picked ' + m.got + ' from this list. Deleting it needs the Google Sheet script version ' + PICK3_V + '. Use <b>Not picked…</b> on a line for now.'; return; }
      var left = m.all - m.got, kept = p.off === false;
      askSure(msg, { what: 'Delete ' + esc(pickTitle(p)) + '? ' + (kept ? 'Stock was not changed by this list.' : '<b>' + left + '</b> nets not picked go back into stock' + (p.boxed ? ' and their boxes' : '') + '.') + (m.got ? ' The <b>' + m.got + '</b> already picked stay off stock.' : ''),
        reasons: ['Test or mistake', 'Wrong list', 'Orders cancelled'], acts: [['del', 'Delete', true], ['edit', 'Delete and edit again']] }, function (act, reason) {
        var text = m.ids.map(function (n) { var l = p.lines[n.id], q = Math.max(0, l.qty - l.picked); return q ? szText(n.size) + ' ' + n.color + ' ' + q : ''; }).filter(Boolean).join('\n');
        if (m.got === 0 && !v16) { // older sheet script: Undo Final does the same when nothing is picked
          if (!kept) m.ids.forEach(function (n) { S.stock[n.id] = onHand(n.id) + p.lines[n.id].qty; (p.boxed ? p.lines[n.id].from || [] : []).forEach(function (f) { shelfAdd(f[0], n.id, f[1]); }); });
          addLog({ type: 'PICKUNDO', who: sess.emp, list: p.id, keep: kept, reason: reason, lines: m.ids.map(function (n) { return { net: n.id, qty: p.lines[n.id].qty }; }), qty: m.all, note: pickTitle(p) + ': deleted' + (kept ? '' : ', ' + m.all + ' nets back to stock') + ' · reason: ' + reason });
        } else {
          m.ids.forEach(function (n) { var l = p.lines[n.id], q = Math.max(0, l.qty - l.picked); if (!q || kept) return;
            S.stock[n.id] = onHand(n.id) + q;
            if (p.boxed) { var rest = q; (l.from || []).forEach(function (f) { var k = Math.min(rest, f[1]); if (k > 0) { shelfAdd(f[0], n.id, k); rest -= k; } }); } });
          addLog({ type: 'PICKDEL', who: sess.emp, list: p.id, keep: kept, reason: reason, qty: kept ? 0 : left, note: pickTitle(p) + ': deleted' + (kept || !left ? '' : ', ' + left + ' nets back to stock') + ' · reason: ' + reason });
        }
        delete S.picks[p.id]; S.undo = null; save();
        toast(pickTitle(p) + ' deleted.' + (!kept && left ? ' ' + left + ' nets back in stock.' : ''));
        viewPick();
        if (act === 'edit') { var f = document.getElementById('pIn'); f.value = text; document.getElementById('pGo').click(); if (f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      });
    }; });
    el.querySelectorAll('[data-plback]').forEach(function (b) { b.onclick = function () {
      var k = b.dataset.plback.split('|'), p = S.picks[k[0]], n = BY_ID[k[1]], l = p.lines[n.id], left = Math.max(0, l.qty - l.picked), td = b.parentNode, kept = p.off === false;
      td.innerHTML = '<div class="pl-back">' + (kept ? '<button class="btn primary" data-plgo="0">Take off the list (' + left + ')</button>' : '<button class="btn primary" data-plgo="1">Back to stock (' + left + ')</button><button class="btn" data-plgo="0">Not on the shelf</button>') + '</div>';
      td.querySelectorAll('[data-plgo]').forEach(function (g) { g.onclick = function () {
        var restock = g.dataset.plgo === '1';
        var back = restock && p.boxed ? ((l.from || [])[0] || [n.pick])[0] : '';
        l.qty -= left; pickTick(p.id, n.id, 0); if (restock) S.stock[n.id] = onHand(n.id) + left;
        if (back) shelfAdd(back, n.id, left);
        addLog({ type: 'PICKBACK', who: sess.emp, list: p.id, net: n.id, qty: left, restock: restock, backTo: back, note: pickTitle(p) + ': ' + left + ' not picked · ' + (kept ? 'off the list, stock not changed' : restock ? 'back to stock' : 'not on the shelf, stays off stock') });
        S.undo = null; save(); toast(netLabel(n) + ': ' + left + (restock ? ' back to stock.' : ' taken off the list.')); drawOpen();
      }; });
    }; });
  }
  // One card for every delete or undo (owner 2 Dec 2026): what changes, a reason, then the buttons. o = { what (html), reasons, acts: [[key, label, primary]] }
  function askSure(el, o, done) {
    var why = '';
    el.innerHTML = '<div class="cfm light sure"><div class="cfm-what">' + o.what + '</div><div class="small"><b>Why?</b></div><div class="chips sure-r">' + (o.reasons || []).concat(['Other']).map(function (r) { return '<button type="button" class="chip" data-sr="' + esc(r) + '">' + esc(r) + '</button>'; }).join('') + '</div>' +
      '<input class="sure-o" maxlength="80" placeholder="What happened?" hidden><div class="cfm-b">' + o.acts.map(function (a) { return '<button type="button" class="btn' + (a[2] ? ' primary' : '') + '" data-sa="' + a[0] + '" disabled>' + esc(a[1]) + '</button>'; }).join('') + '<button type="button" class="btn" data-sa="">Back</button></div></div>';
    var oi = el.querySelector('.sure-o'), btns = el.querySelectorAll('[data-sa]');
    function ready() { var ok = why && (why !== 'Other' || oi.value.trim()); btns.forEach(function (b) { if (b.dataset.sa) b.disabled = !ok; }); }
    el.querySelectorAll('[data-sr]').forEach(function (c) { c.onclick = function (e) { e.stopPropagation(); why = c.dataset.sr; el.querySelectorAll('[data-sr]').forEach(function (x) { x.classList.toggle('on', x === c); }); oi.hidden = why !== 'Other'; if (!oi.hidden) oi.focus(); ready(); }; });
    oi.oninput = ready; oi.onclick = function (e) { e.stopPropagation(); };
    btns.forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); if (!b.dataset.sa) { el.innerHTML = ''; return; } if (b.disabled) return; el.innerHTML = ''; done(b.dataset.sa, why === 'Other' ? 'Other: ' + oi.value.trim() : why); }; });
  }

  // ---------- rack map ----------
  // ---------- type choice (owner 19 Dec 2026): Doors · Windows · Exhaust · All, remembered per phone ----------
  // Windows and Exhaust show only when the Window racks switch lets this person see them.
  function typeChoices(all) { var t = [['Door', 'Doors']]; if (winOn()) t.push(['Window', 'Windows'], ['Exhaust', 'Exhaust']); if (all !== false && winOn()) t.push(['All', 'All']); return t; }
  function typeNow(k, all) { var v = (S.settings && S.settings[k]) || 'Door'; return typeChoices(all).some(function (x) { return x[0] === v; }) ? v : 'Door'; }
  function typeSelect(id, k, all) { if (!winOn()) return ''; var v = typeNow(k, all); return '<label class="f tsel">Show<select id="' + id + '">' + typeChoices(all).map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === v ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>'; }
  function typeWire(id, k, redraw) { var el = document.getElementById(id); if (el) el.onchange = function () { S.settings[k] = el.value; save(); redraw(); }; }
  function typeHas(t, n) { return t === 'All' || (n ? (n.type || 'Door') === t : false); }
  function sidesOf(t) { return ALL_SIDES.filter(function (s) { return (t === 'All' && (sideType(s) === 'Door' || winOn())) || sideType(s) === t; }); }
  function sideStat(s) { // worst box on a side, for the floor plan: { out, low, boxes }
    var o = { out: 0, low: 0, boxes: 0 };
    for (var c = 1; c <= 6; c++) for (var r = 1; r <= 5; r++) { var code = s + '-C' + c + '-R' + r, bx = BOXES[code]; if (!bx) continue; o.boxes++; var st = isEmpty(code) ? 'out' : status(netsAt(code)[0]); if (st === 'out') o.out++; else if (st === 'low') o.low++; }
    return o;
  }
  function viewRacks(keepQ) {
    var t = typeNow('rackType'), zoomOk = !TOUCH, z = zoomOk ? (S.settings.rackZoom == null ? 2 : S.settings.rackZoom) : 2, COLS = window.RACK_COLS || 6;
    if (!zoomOk && z === 0) z = 2;
    var win = t !== 'Door';
    h('<div class="row rack-top" style="justify-content:space-between;align-items:flex-end"><h2>Rack map</h2><div class="row" style="align-items:flex-end">' + typeSelect('rType', 'rackType') +
      (zoomOk ? '<div class="zoom" role="group" aria-label="Zoom"><button type="button" class="btn" data-z="-1" aria-label="Zoom out"' + (z <= 0 ? ' disabled' : '') + '>−</button><button type="button" class="btn" data-z="fit">Fit</button><button type="button" class="btn" data-z="1" aria-label="Zoom in"' + (z >= 3 ? ' disabled' : '') + '>+</button>' + tipBtn('ZOOM') + '</div>' : '') +
      checkBtn('chkR') + '<label class="f">Find a size<input id="rq" placeholder="' + (winOn() ? 'e.g. 205x90 or 90 120' : 'e.g. 205x90') + '"></label></div></div>' +
      (t === 'Door' ? '<div class="note small">Door nets: sizes in number order. Popular sizes on R2–R4, slow sizes on R1/R5. Colors Black, Brown, Grey left to right. Extra stock sits on top of the racks. 210×100 is in AR columns 1–3, picked from R3.</div>'
        : t === 'All' ? '<div class="note small">Every rack in walking order: the inside room (exhaust) first, then outside A–D (doors) and E–N (windows).</div>'
        : '<div class="note small">' + (t === 'Exhaust' ? 'Exhaust nets: inside room, racks O, P, Q in one row. Front face OF, PF, QF, then round the Q end, back face QB, PB, OB.' : 'Window nets: outside racks E to N, small to large.') + ' One column = one size (small number first). <b>Row = colour</b>: R3 Black · R4 Grey · R2 Cream · R1 White · R5 Returns (kept empty). ' + tipBtn('WINROWS') + '</div>') +
      '<div class="legend"><span><i style="background:var(--soft-ok)"></i>Pick box, healthy</span><span><i style="background:var(--soft-warn)"></i>Low</span><span><i style="background:var(--soft-bad)"></i>Out / box empty</span>' + (t === 'Door' || t === 'All' ? '<span><i style="border:1px dashed var(--ink)"></i>Backup</span>' : '') + (win ? '<span><i style="border:1px dashed var(--line)"></i>Returns box</span>' : '') + '</div>' +
      '<div class="small muted">' + (z === 0 ? 'Floor plan: click a side to open it.' : 'Tap a box to see everything about that net.') + '</div><div class="pop" id="boxInfo" hidden></div><div class="sides z' + z + '" id="sides"></div>');
    var out = '';
    function grid(s) {
      var rg = SIDE_RNG[s] ? rngOf(s)[0] + ' – ' + rngOf(s)[1] + (s === 'AR' ? ' + 210x100' : '') : '';
      var g = '<div class="side" id="side-' + s + '"><div><button type="button" class="tag sidebtn' + (/[RB]$/.test(s) ? ' r' : '') + '" data-side="' + s + '" title="Open this side large">' + s + '</button> <span class="small muted">' + esc(rg) + '</span></div><div class="rack" style="grid-template-columns:30px repeat(' + COLS + ',minmax(0,1fr))"><div></div>';
      for (var c = 1; c <= COLS; c++) g += '<div class="h">C' + c + '</div>';
      for (var r = USE_R6 ? 6 : 5; r >= 1; r--) {
        g += '<div class="h">R' + r + '</div>';
        for (var c2 = 1; c2 <= COLS; c2++) {
          var code = s + '-C' + c2 + '-R' + r, bx = BOXES[code];
          if (!bx) { g += RETURNS[code] ? '<div class="bx res" data-b="' + code + '" title="' + code + ' · Returns (kept empty)"><span>Returns</span></div>' : '<div class="bx free" data-b="' + code + '">·</div>'; continue; }
          var list = netsAt(code), n = list[0], st = isEmpty(code) ? 'out' : (bx.kind === 'bin' ? (list.some(function (x) { return status(x) === 'out'; }) ? 'out' : list.some(function (x) { return status(x) === 'low'; }) ? 'low' : 'ok') : status(n));
          g += '<div class="bx ' + st + (bx.role === 'backup' ? ' bkp' : '') + '" data-b="' + code + '" data-s="' + esc(n.size) + '" title="' + code + ' · ' + esc(netLabel(n)) + '"><span>' + esc(szText(n.size)) + '</span><span>' + (bx.kind === 'bin' ? '3 bins' : n.color) + (bx.role === 'backup' ? ' ·B' : '') + '</span>' + (boxKnown(code) ? '<span class="q">' + boxTotal(code) + '</span>' : '') + '</div>';
        }
      }
      return g + '</div></div>';
    }
    if (z === 0) { // floor plan: the inside room and the outside racks A to N, each side coloured by its worst box
      var tile = function (s) { var o = sideStat(s), dim = t !== 'All' && sideType(s) !== t; return '<button type="button" class="fp-t ' + (o.out ? 'out' : o.low ? 'low' : 'ok') + (dim ? ' dim' : '') + '" data-side="' + s + '" title="' + s + ' · ' + esc(rngOf(s).join(' – ')) + '"><b>' + s + '</b><small>' + (o.out ? o.out + ' out' : o.low ? o.low + ' low' : 'ok') + '</small></button>'; };
      var racks = []; DOOR_SIDES.concat(WIN_SIDES).forEach(function (s) { if (WIN_INSIDE.indexOf(s) >= 0 || (sideType(s) !== 'Door' && !winOn())) return; var k = s.charAt(0); if (racks.indexOf(k) < 0) racks.push(k); });
      out = '<div class="fp">' + (winOn() ? '<div class="fp-room"><div class="fp-h">Inside room · exhaust · packing zone in the centre</div><div class="fp-face"><span class="fp-l">Front face (toward packing)</span>' + ['OF', 'PF', 'QF'].map(tile).join('') + '</div><div class="fp-face"><span class="fp-l">Back face</span>' + ['QB', 'PB', 'OB'].map(tile).join('') + '</div><div class="small muted">O by the exit door to N · Q at the main door end</div></div>' : '') +
        '<div class="fp-out"><div class="fp-h">Outside racks · A at the main door end' + (winOn() ? ' · A–D doors, E–N windows' : '') + '</div><div class="fp-row">' + racks.map(function (k) { return '<div class="fp-rack"><span class="fp-l">' + k + '</span>' + tile(k + 'L') + tile(k + 'R') + '</div>'; }).join('') + '</div></div></div>';
    } else {
      var shown = sidesOf(t);
      if (t === 'Exhaust' || t === 'All') { // the inside faces are one joined row of 18 boxes on the floor: draw each face as one row
        var face = function (title, list) { return '<div class="face"><div class="fp-h">' + title + '</div><div class="face-row">' + list.map(grid).join('') + '</div></div>'; };
        if (shown.indexOf('OF') >= 0) out += face('Inside room · front face (toward packing), left to right', ['OF', 'PF', 'QF']) + face('Inside room · back face (walk round the Q end), left to right', ['QB', 'PB', 'OB']);
        shown = shown.filter(function (s) { return WIN_INSIDE.indexOf(s) < 0; });
      }
      out += shown.map(grid).join('');
    }
    document.getElementById('sides').innerHTML = out;
    typeWire('rType', 'rackType', function () { viewRacks(); });
    app.querySelectorAll('[data-z]').forEach(function (b) { b.onclick = function () { var v = b.dataset.z; S.settings.rackZoom = v === 'fit' ? 2 : Math.max(0, Math.min(3, z + Number(v))); save(); viewRacks(); }; });
    var sidesEl = document.getElementById('sides');
    if (zoomOk) sidesEl.addEventListener('wheel', function (e) { if (!e.ctrlKey) return; e.preventDefault(); var nz = Math.max(0, Math.min(3, z + (e.deltaY < 0 ? 1 : -1))); if (nz !== z) { S.settings.rackZoom = nz; save(); viewRacks(); } }, { passive: false });
    app.querySelectorAll('[data-side]').forEach(function (b) { b.onclick = function () { // open one side large
      var sd = b.dataset.side, st = sideType(sd); if (typeNow('rackType') !== 'All' && typeNow('rackType') !== st) S.settings.rackType = st;
      S.settings.rackZoom = z === 0 ? 2 : 3; save(); viewRacks();
      var el = document.getElementById('side-' + sd); if (el) { el.scrollIntoView({ block: 'start' }); el.classList.add('flash'); setTimeout(function () { el.classList.remove('flash'); }, 1600); }
    }; });
    // tap a box: a pop-up in front of the screen (owner 22 Nov 2026): the total first, then one line per place it sits.
    // The lines always add up to the total. No pictures: plain numbers that are easy to read on a phone.
    function info(code) {
      var bx = BOXES[code], n = bx ? netsAt(code)[0] : null, edit = bx && can('Manager') && sheetV8();
      boxPop(document.getElementById('boxInfo'), code, { extra: bx ? (edit ? '<details class="pop-edit"><summary>Change a number (manager)</summary>' + editForm(code, n, topOf(n.id)) + '</details>'
        : (can('Manager') ? '<div class="small muted">Changing a box number needs the Google Sheet script version ' + BOXQTY_V + '.</div>' : '')) : '' });
      if (edit) wireEdit(code, n);
    }
    // manager: change the number in this box, the full boxes on top, or the part boxes on top. Reason needed; the total moves by the difference.
    function editForm(code, n, t) {
      return '<div class="seg" role="tablist">' + (isWin(n) ? [['box', 'This box'], ['part', 'Boxes on top']] : [['box', 'This box'], ['full', 'Full boxes on top'], ['part', 'Part boxes on top']]).map(function (x, i) { return '<button type="button" class="seg-b' + (i ? '' : ' on') + '" data-seg="' + x[0] + '">' + x[1] + '</button>'; }).join('') + tipBtn('EDIT') + '</div>' +
        '<div data-pane="box"><label class="f">Nets in ' + esc(code) + ' now<input id="bqQty" type="number" min="0" inputmode="numeric" value="' + (S.shelf[countKey(code, n.id)] ? counted(code, n.id) : '') + '"></label></div>' +
        '<div data-pane="full" hidden><div class="pa-top-r"><span class="pa-top-l">Full boxes on top<small>' + TOP_BOX + ' nets each</small></span><span class="stepper"><button type="button" data-st="-1" aria-label="One less">−</button><input id="bqFull" type="number" min="0" inputmode="numeric" value="' + t.full + '"><button type="button" data-st="1" aria-label="One more">+</button></span></div></div>' +
        '<div data-pane="part" hidden>' + topForm('bqT', t).replace('<div class="pa-top-r"><span class="pa-top-l">Full boxes', '<div class="pa-top-r" hidden><span class="pa-top-l">Full boxes') + '</div>' +
        '<div class="small bq-prev" id="bqPrev"></div><div class="row" style="align-items:flex-end">' + reasonSelect('bqWhy') + '</div><div class="row"><button class="btn primary" id="bqSave">Save</button></div><div class="small" id="bqMsg"></div>';
    }
    function wireEdit(code, n) {
      var el = document.getElementById('boxInfo'), seg = 'box', t0 = topOf(n.id), tf = topFormWire('bqT', function () { prev(); });
      function want() { // what the manager typed: { loc, q, parts, text } or null
        if (seg === 'box') { var q = parseInt(document.getElementById('bqQty').value, 10); return q >= 0 ? { loc: code, q: q, text: code + ': ' + counted(code, n.id) + ' → ' + q, odd: oddBox(q, boxCap(code, n.id)), same: q === counted(code, n.id) && !!S.shelf[countKey(code, n.id)] } : null; }
        var full = seg === 'full' ? parseInt(document.getElementById('bqFull').value, 10) : t0.full, parts = seg === 'part' ? tf.read().parts : t0.kept;
        if (!(full >= 0)) return null;
        var q = full * TOP_BOX + sum(parts), t1 = topSplit(q, parts, t0.box);
        return { loc: FLOOR2, q: q, parts: parts, text: 'Top: ' + topText(t0) + ' → ' + topText(t1), odd: q - t0.q >= ODD_TOP ? '<b>' + (q - t0.q) + '</b> more nets on top.' : t0.box && parts.some(function (x) { return x >= TOP_BOX; }) ? 'A part box has fewer than ' + TOP_BOX + ' nets.' : '', same: topText(t1) === topText(t0) };
      }
      function prev() { var w = want(), p = document.getElementById('bqPrev'); if (!p) return; p.innerHTML = w ? esc(w.text) + ' · total ' + onHand(n.id) + ' → <b>' + (onHand(n.id) + w.q - counted(w.loc, n.id)) + '</b>' : ''; }
      el.querySelectorAll('[data-seg]').forEach(function (b) { b.onclick = function () {
        seg = b.dataset.seg; el.querySelectorAll('[data-seg]').forEach(function (x) { x.classList.toggle('on', x === b); });
        el.querySelectorAll('[data-pane]').forEach(function (x) { x.hidden = x.dataset.pane !== seg; }); prev();
      }; });
      el.querySelector('[data-pane="full"]').onclick = function (e) { var b = e.target.closest('[data-st]'); if (b) { e.stopPropagation(); stepIt(b, +b.dataset.st, 0); } };
      ['bqQty', 'bqFull'].forEach(function (id) { document.getElementById(id).oninput = prev; });
      prev();
      document.getElementById('bqSave').onclick = function () {
        var w = want(), msg = document.getElementById('bqMsg'), why = readReason('bqWhy');
        if (!w) { msg.textContent = 'Type the number that is really there (0 or more).'; return; }
        if (w.same) { msg.textContent = 'That is already the number.'; return; }
        if (why === null) { msg.textContent = 'Pick a reason first.'; return; }
        var go = function () {
          var x = setBoxQty(w.loc, n.id, w.q, why, '', w.loc === FLOOR2 ? { parts: w.parts } : null); save();
          toast((w.loc === FLOOR2 ? 'Top of racks' : w.loc) + ' · ' + netLabel(x.n) + ' changed. Total now ' + onHand(n.id) + '.');
          document.body.classList.remove('pop-on'); viewRacks(); setTimeout(function () { var b = app.querySelector('[data-b="' + code + '"]'); if (b) b.click(); }, 0);
        };
        if (!w.odd && !checkOn()) { go(); return; }
        msg.innerHTML = '<div class="cfm' + (w.odd ? ' cfm-warn' : '') + ' light">' + (w.odd ? '<div class="cfm-w"><b>Are you sure?</b> ' + w.odd + '</div>' : '') + '<div class="cfm-what">' + esc(w.text) + '</div><div class="cfm-b"><button type="button" class="btn primary" id="bqYes">Yes, save</button><button type="button" class="btn" id="bqBack">Back</button></div></div>';
        document.getElementById('bqYes').onclick = go; document.getElementById('bqBack').onclick = function () { msg.innerHTML = ''; };
      };
    }
    app.querySelectorAll('.bx').forEach(function (b) { b.onclick = function () { info(b.dataset.b); }; });
    var rq = document.getElementById('rq');
    rq.oninput = function () {
      var v = rq.value.trim().toLowerCase(), hits = v ? sizeHits(v).filter(function (x) { return !x.made; }) : [], sz = {}; hits.forEach(function (x) { sz[x.size] = x.type; });
      var any = false; app.querySelectorAll('.bx').forEach(function (b) { var on = !!sz[b.dataset.s]; b.classList.toggle('hl', on); if (on) any = true; });
      if (v && !any && hits.length && typeNow('rackType') !== 'All') { S.settings.rackType = hits[0].type; if (!S.settings.rackZoom) S.settings.rackZoom = 2; save(); viewRacks(v); return; } // the size is on another kind of rack: show it
      var first = app.querySelector('.bx.hl'); if (first && hits.some(function (x) { return x.exact; })) first.scrollIntoView({ block: 'center' });
      if (v && !hits.length) { var mt = sizeHits(v).filter(function (x) { return x.made && x.exact; })[0]; if (mt) toast(szText(mt.size) + ' is not on the racks: made to order, kept on top above ' + winSideFor(mt.size) + ' when there are any.'); }
    };
    if (keepQ) { rq.value = keepQ; rq.oninput(); rq.focus(); }
  }

  // ---------- box summary: one pop-up for the Rack map and for Check (owner 22 Nov 2026, Check 26 Nov 2026) ----------
  // The total first, then one line per place it sits; the lines always add up to the total. In production and packed nets
  // kept apart show under it for information only: they are not stock. opt.top = html at the top, opt.extra = html before
  // the buttons (manager edit on the Rack map), opt.foot = buttons instead of the one Close, opt.onclose.
  function boxPop(el, code, opt) {
    opt = opt || {};
    var bx = BOXES[code];
    var close = function () { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('pop-on'); if (opt.onclose) opt.onclose(); };
    el.onclick = function (e) { if (opt.stop) e.stopPropagation(); if (e.target === el || e.target.closest('[data-popx]')) close(); };
    el.onkeydown = function (e) { if (e.key === 'Escape') close(); };
    var r = boxRec(code), list = bx ? netsAt(code) : [], n = list[0], btns = opt.foot || '<button type="button" class="btn dark pop-x" data-popx="1">Close</button>';
    if (!bx) {
      el.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true">' + (opt.top || '') + '<div class="pop-h"><div class="pop-net">' + esc(code) + '</div><div class="small">' + esc(locHint(code)) + (RETURNS[code] ? '. <b>Returns box</b>: kept empty for now (window and exhaust R5). The manager will say how it is used.' : '. No net here.') + '</div></div>' + btns + '</div>';
      el.hidden = false; document.body.classList.add('pop-on'); return;
    }
    var t = topOf(n.id), boxesIn = inBoxes(n.id), left = pickLeft(n.id) - boxedLeft(n.id), nb = onHand(n.id) - boxesIn - t.q + left, rows = '';
    homeOf(n).forEach(function (c) {
      var known = !!S.shelf[countKey(c, n.id)], b = BOXES[c];
      rows += '<div class="pl' + (c === code ? ' here' : '') + '"><span>' + (b.role === 'pick' ? 'Pick box' : 'Backup box') + ' <code>' + esc(c) + '</code>' + (c === code ? ' <em>this box</em>' : '') + '<small>' + (isEmpty(c) ? 'marked empty · ' : '') + (boxCap(c, n.id) ? 'a full box holds ' + boxCap(c, n.id) : 'counted, no fixed size') + '</small></span><b>' + (known ? counted(c, n.id) : '—') + '</b></div>';
    });
    rows += '<div class="pl"><span>' + (isWin(n) ? 'On top, ' + esc(topWhere(n).slice(4)) : 'On top of the racks') + '<small>' + (t.q ? esc(topText(t, true)) + (t.box ? ' · ' + TOP_BOX + ' in a full box' : '') : 'none') + '</small></span><b>' + t.q + '</b></div>';
    if (left) rows += '<div class="pl"><span>On the pick list<small>already off stock, still to pick</small></span><b>−' + left + '</b></div>';
    if (nb > 0) rows += '<div class="pl"><span>Not in a box<small>in stock, no box number yet</small></span><b>' + nb + '</b></div>';
    var rack = homeOf(n).reduce(function (a, c) { return a + counted(c, n.id); }, 0), pr = prodOf(n.id);
    el.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true" aria-label="Box ' + esc(code) + '">' + (opt.top || '') +
      '<div class="pop-h"><div class="pop-net"><span class="sw sw-' + n.color + '"></span>' + esc(szText(n.size).replace('x', ' × ')) + ' ' + esc(n.color) + '</div>' +
      '<div class="small"><b>' + esc(code) + '</b> · ' + (bx.role === 'pick' ? 'PICK box' : 'BACKUP box') + ' · ' + esc(locHint(code)) + (r && r.state !== 'empty' && r.made ? ' · made ' + esc(fmtD(r.made)) : '') + '</div></div>' +
      '<div class="pop-tot"><span>Total in stock</span><b>' + onHand(n.id) + '</b></div>' +
      '<div class="pop-list">' + rows + '<div class="pl sum"><span>Adds up to</span><b>' + (boxesIn + t.q - left + Math.max(0, nb)) + '</b></div></div>' +
      (nb < 0 ? '<div class="pop-warn">The boxes and the top hold <b>' + (-nb) + '</b> more than the total. Count this net again (Box recount), or a manager fixes a box number below.</div>' : '') +
      '<div class="pop-foot"><span>Ready to pick on the racks <b>' + rack + '</b></span><span>Out today <b>' + outToday(n.id) + '</b></span></div>' +
      '<div class="pop-list pop-prod"><div class="pl"><span>In production<small>' + (pr.n ? esc(pr.steps) + ' · not in stock yet' : 'none') + '</small></span><b>' + pr.n + '</b></div>' +
      (pr.apart ? '<div class="pl"><span>Packed, not in stock<small>ready for FBA, bulk buyer or hold</small></span><b>' + pr.apart + '</b></div>' : '') + '</div>' +
      (opt.extra || '') +
      '<div class="small"><a href="#help?q=I tapped a box">What do these numbers mean?</a></div>' + btns + '</div>';
    el.hidden = false; document.body.classList.add('pop-on');
  }
  function prodOf(id) { // nets of this size and colour in work orders: by step (not stock yet), and packed nets kept apart (never stock)
    var by = {}, n = 0, apart = 0;
    Object.keys(woState().orders).forEach(function (k) {
      var o = S.wo.orders[k];
      if (!o.nets) { if (o.state !== 'done' && o.net === id) { var q = Math.max(0, o.qty - o.racked - o.rejected - (o.ready || 0) - (o.shipped || 0)); if (q) { by[''] = (by[''] || 0) + q; n += q; } } return; }
      woNetList(o).forEach(function (x) {
        if (woNetId(o, x) !== id) return;
        if (x.st === 'ready') { apart++; return; }
        if (x.st === 'racked' || x.st === 'rejected' || x.st === 'shipped' || x.st === 'closed') return;
        var s = x.step >= WO_RACK ? 'Packed' : WO_STEPS[x.step]; by[s] = (by[s] || 0) + 1; n++;
      });
    });
    var steps = WO_STEPS.slice(0, WO_RACK).concat(['Packed']).filter(function (s) { return by[s]; }).map(function (s) { return s + ' ' + by[s]; });
    return { n: n, apart: apart, steps: steps.join(' · ') || (n ? 'in work orders' : '') };
  }

  // ---------- Check (owner 26 Nov 2026): scan a box label or a net label, or type a size, and see its summary ----------
  // Read only: it never changes stock or sends anything, so everyone can use it, also offline (last synced numbers).
  // Uses only what this phone already has, so it needs no new Google Sheet script.
  var chk = { ok: false, cam: '', camCls: '' };
  function chkEl() {
    var el = document.getElementById('chk');
    if (!el) { el = document.createElement('div'); el.className = 'pop'; el.id = 'chk'; el.hidden = true; app.appendChild(el); }
    return el;
  }
  function chkTime(iso) { var d = new Date(iso); return (isToday(iso) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ') + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  function chkAsOf() { // offline: the last numbers this phone got, with their time
    if (!sheetOn()) return '';
    var at = syncState.at || S.outAt, off = !!syncState.err || navigator.onLine === false;
    if (!off && syncState.at) return '';
    return '<div class="chk-asof">' + (off ? 'No internet. ' : '') + (at ? 'Numbers as of ' + esc(chkTime(at)) + '.' : 'Numbers not synced yet.') + '</div>';
  }
  function chkFoot() { return '<div class="pop-x2"><button type="button" class="btn primary" data-chk-next="1">Next</button><button type="button" class="btn dark" data-popx="1">Close</button></div>'; }
  function chkWire(el) {
    var nx = el.querySelector('[data-chk-next]'); if (nx) nx.onclick = function () { chkStart(''); if (TOUCH) chkCam(); };
    var nt = el.querySelector('[data-chk-net]'); if (nt) nt.onclick = function () { chkNet(BY_ID[nt.dataset.chkNet]); };
  }
  function chkFresh() { // online: get the newest numbers, then draw the summary again (nothing typed is lost)
    if (!sheetOn() || !signedIn()) return;
    pull().then(function (c) { var el = document.getElementById('chk'); if (!c || !el || el.hidden) return; var b = el.querySelector('[data-chk-code]'); if (b) chkCode(b.dataset.chkCode); else { var a = el.querySelector('.chk-asof'); if (a) a.outerHTML = chkAsOf(); } });
  }
  function openCheck() { chkStart(''); if (TOUCH) chkCam(); chkFresh(); }
  function chkStart(msg) {
    var el = chkEl();
    el.innerHTML = '<div class="pop-card chk-card" role="dialog" aria-modal="true" aria-label="Check">' +
      '<div class="pop-h"><div class="pop-net">Check ' + tipBtn('LOOK') + '</div><div class="small">Scan a box label or a net label, or type a size.</div></div>' + chkAsOf() +
      '<button type="button" class="btn camBtn" id="chkCam">Scan with camera</button>' +
      '<label class="f">Or type a size or box code<input id="chkIn" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. 230x140 or AL-C5-R3"></label>' +
      '<div id="chkMsg" class="chk-msg" role="status">' + msg + '</div><div id="chkPick"></div>' +
      '<button type="button" class="btn dark pop-x" data-popx="1">Close</button></div>';
    var close = function () { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('pop-on'); };
    el.onclick = function (e) { e.stopPropagation(); if (e.target === el || e.target.closest('[data-popx]')) close(); };
    el.onkeydown = function (e) { if (e.key === 'Escape') close(); };
    el.hidden = false; document.body.classList.add('pop-on');
    var inp = document.getElementById('chkIn');
    document.getElementById('chkCam').onclick = chkCam;
    inp.oninput = function () { chkSizes(inp.value); };
    inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); var v = inp.value; if (!chkCode(v)) { inp.select(); } } };
    document.getElementById('chkPick').onclick = function (e) {
      var s = e.target.closest('[data-chk-size]'), c = e.target.closest('[data-chk-net]');
      if (s) { inp.value = s.dataset.chkSize; chkSizes(inp.value, s.dataset.chkType); } else if (c) chkNet(BY_ID[c.dataset.chkNet]);
    };
    if (!TOUCH) inp.focus();
  }
  function chkSizes(v, type) { // "230x140", "90 120" or "230": the matching sizes, then the colours of one size
    var pick = document.getElementById('chkPick'); if (!pick) return;
    if (!/^\s*\d/.test(String(v || ''))) { pick.innerHTML = ''; return; }
    var hits = sizeHits(v).filter(function (x) { return !x.made && (!type || x.type === type); }), ex = hits.filter(function (x) { return x.exact; });
    var one = ex.length === 1 ? ex[0] : type && hits.length === 1 ? hits[0] : null;
    if (one) {
      var ns = NETS.filter(function (x) { return x.size === one.size && x.type === one.type && netVisible(x); }).sort(function (a, b) { return COLORS.indexOf(a.color) - COLORS.indexOf(b.color); });
      pick.innerHTML = '<div class="small">' + esc(sizeBtnText(one)) + ': tap the color</div><div class="qtyrow">' + ns.map(function (n) { return '<button type="button" class="btn colorbtn" data-chk-net="' + n.id + '"><span class="sw sw-' + n.color + '"></span>' + esc(n.color) + ' <span class="small muted">(' + onHand(n.id) + ')</span></button>'; }).join('') + '</div>';
      return;
    }
    var mixed = hits.some(function (x) { return x.type === 'Door'; }) && hits.some(function (x) { return x.type !== 'Door'; });
    hits = hits.slice(0, 12);
    pick.innerHTML = hits.length ? '<div class="small">Tap the size</div><div class="chips chk-sizes">' + hits.map(function (x) { return '<button type="button" class="chip" data-chk-size="' + x.size + '" data-chk-type="' + x.type + '">' + esc(szText(x.size) + (mixed || x.type !== 'Door' ? ' · ' + x.type : '')) + '</button>'; }).join('') + '</div>' : '<div class="small">No net size like ' + esc(v) + '.</div>';
  }
  function chkNet(n) {
    if (!n) return;
    if (n.pick !== FLOOR2) return chkBox(n.pick);
    var t = topOf(n.id), el = chkEl();
    el.innerHTML = '<div class="pop-card"><div class="pop-h"><b>' + esc(netLabel(n)) + '</b></div><div>Kept only on top, ' + esc(topWhere(n)) + '.</div><div class="big">' + t.total + ' on top</div>' + (t.total ? '<div class="small">' + esc(topText(t)) + '</div>' : '') + '<div class="small">Total in stock: ' + onHand(n.id) + '</div>' + chkFoot() + '</div>';
    chkWire(el);
  }
  function chkBox(code) {
    var el = chkEl();
    boxPop(el, code, { top: chkAsOf(), foot: chkFoot(), stop: true });
    var c = el.querySelector('.pop-card'); if (c) c.setAttribute('data-chk-code', code);
    chkWire(el);
  }
  function chkCode(raw) { // true = understood (the camera closes), false = try again
    var code = String(raw || '').trim().toUpperCase(), msg = document.getElementById('chkMsg');
    if (!code) return false;
    if (code === '2F') code = FLOOR2;
    var p = woParse(code), net = NETS.filter(function (x) { return x.id.toUpperCase() === code; })[0];
    if (BOXES[code]) { chkBox(code); return true; }
    if (RETURNS[code]) { chkStart(code + ' is a Returns box (row 5 of the window racks). It stays empty for now.'); return true; }
    if (net) { chkNet(net); return true; }
    if (p) { chkWo(p, code); return true; }
    if (code === FLOOR2) { chkStart('Top of the racks has no fixed places. Type the size to see its top boxes.'); return true; }
    if (/^\d/.test(code)) {
      chkSizes(code);
      var one = document.querySelectorAll('#chkPick [data-chk-size]');
      if (one.length === 1) { document.getElementById('chkIn').value = one[0].dataset.chkSize; chkSizes(one[0].dataset.chkSize, one[0].dataset.chkType); }
      chk.cam = ''; return !!document.querySelector('#chkPick [data-chk-net], #chkPick [data-chk-size]');
    }
    var say = /^EMP-/.test(code) ? 'That is a badge. Scan a box label or a net label.' : /^(CMD|QTY)-/.test(code) ? 'That is a command. Scan a box label or a net label.' : 'Not a box or net label: ' + code + '.';
    chk.cam = say; chk.camCls = 'bad';
    if (msg) { msg.textContent = say; msg.className = 'chk-msg bad'; }
    return false;
  }
  function chkWo(p, code) { // a work order net label: where the net is now, and its order
    var f = woFind(p), el = chkEl();
    if (!f) { chkStart(esc(code) + ': this net label is not in the app. The order may be finished long ago, or deleted.'); return; }
    var o = f.o, x = f.x, n = BY_ID[woNetId(o, x)], nx = woNext(x, o), old = x.label !== p.label;
    var close = function () { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('pop-on'); };
    el.onclick = function (e) { e.stopPropagation(); if (e.target === el || e.target.closest('[data-popx]')) close(); };
    el.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true" aria-label="Net ' + esc(code) + '" data-chk-code="' + esc(code) + '">' + chkAsOf() +
      '<div class="pop-h"><div class="pop-net">' + (n ? '<span class="sw sw-' + n.color + '"></span>' + esc(szText(n.size).replace('x', ' × ')) + ' ' + esc(n.color) : esc(woNetId(o, x))) + '</div>' +
      '<div class="small"><b>' + esc(woCode(o, x)) + '</b> · work order net ' + x.no + ' of ' + o.qty + '</div></div>' +
      (old ? '<div class="pop-warn">This label was printed again. It no longer works: use the new label <b>' + esc(woCode(o, x)) + '</b>.</div>' : '') +
      '<div class="pop-list">' +
      '<div class="pl"><span>Now<small>' + esc(woWhere(x, o)) + '</small></span></div>' +
      (nx ? '<div class="pl"><span>Next step<small>' + esc(nx.say) + '</small></span></div>' : '') +
      '<div class="pl"><span>Order ' + esc(o.id) + '<small>' + esc(woWhat(o)) + ' · ' + esc(woPurShort(o)) + (o.due ? ' · due ' + esc(woWhen(o.due)) + (woLate(o) ? ' (late)' : '') : '') + '</small></span></div>' +
      '<div class="pl"><span>Where the order\'s nets are<small>' + esc(woProgress(o)) + '</small></span></div></div>' +
      (n ? '<button type="button" class="btn" data-chk-net="' + n.id + '">See ' + esc(netLabel(n)) + ' in stock</button>' : '') + chkFoot() + '</div>';
    el.hidden = false; document.body.classList.add('pop-on');
    chkWire(el);
  }
  function chkCam() {
    if (!window.ArmorXCam) return;
    chk.ok = false; chk.cam = ''; chk.camCls = '';
    window.ArmorXCam.open(function (c) { chk.ok = chkCode(c); }, { keep: function () { return !chk.ok; },
      msg: function () { return { p: 'Check: scan a box label or a net label', f: chk.cam || 'Point the camera at a label', c: chk.camCls }; } });
  }
  function checkBtn(id) { return '<button type="button" class="btn chkBtn" id="' + id + '">Check a box</button>'; }

  // ---------- refill list (every 3-4 days, from the top of the racks) ----------
  function refillLists(rt) { // boxes running low: rows = nets on top to fill them from, none = nothing on top
    var rows = [], none = [];
    NETS.forEach(function (n) {
      if (n.topOnly || !netVisible(n) || !typeHas(rt, n)) return;
      var c = n.pick, known = !!S.shelf[countKey(c, n.id)], have = counted(c, n.id), cap = boxCap(c, n.id) || 20, low = isEmpty(c) || (known && have <= Math.max(2, Math.floor(cap / 4)));
      if (!low) return;
      var t = topOf(n.id); (t.q ? rows : none).push({ n: n, box: c, have: known ? have : 0, top: t });
    });
    return { rows: rows, none: none };
  }
  function viewRefill() { // owner 2 Dec 2026: in IN words. Boxes running low that have nets on top of the racks to fill them from.
    var mgr = can('Manager'), rt = typeNow('refillType'), rl = refillLists(rt), rows = rl.rows, none = rl.none;
    rows.sort(function (a, b) { return sideOrder(a.box, b.box); }); none.sort(function (a, b) { return sideOrder(a.box, b.box); });
    h('<div class="row" style="justify-content:space-between;align-items:flex-end"><h2>Refill list</h2>' + typeSelect('rfType', 'refillType') + '</div><div class="note small">Take the <b>oldest</b> box from the top of the racks. Tap <b>Fill</b>: the app opens <b>IN</b> on that box. Put the nets in, tap how many, then <b>From the top of the racks</b>.</div>' +
      '<div class="card"><h3>Fill from the top (' + rows.length + ')</h3>' + (rows.length ? '<div class="rf">' + rows.map(function (x) {
        return '<div class="rf-r"><div><span class="sw sw-' + x.n.color + '"></span><b>' + esc(netLabel(x.n)) + '</b> <code>' + esc(x.box) + '</code><div class="small muted">In the box: ' + x.have + ' · on top: ' + esc(topText(x.top)) + '</div></div><button type="button" class="btn primary" data-fill="' + x.n.id + '">Fill</button></div>';
      }).join('') + '</div>' : '<div class="small muted">No box is running low with nets on top.</div>') + '</div>' +
      (none.length ? '<details class="card"><summary><h3 style="display:inline">Low, nothing on top (' + none.length + ')</h3></summary><div class="small muted">These boxes are low and there are no nets on top of the racks.' + (mgr ? ' Make more on <a href="#orders">Work orders</a>.' : ' Tell the manager.') + '</div><div class="rf">' +
        none.map(function (x) { return '<div class="rf-r"><div><span class="sw sw-' + x.n.color + '"></span><b>' + esc(netLabel(x.n)) + '</b> <code>' + esc(x.box) + '</code><div class="small muted">In the box: ' + x.have + ' · ' + onHand(x.n.id) + ' in stock</div></div></div>'; }).join('') + '</div></details>' : ''));
    typeWire('rfType', 'refillType', viewRefill);
    app.querySelectorAll('[data-fill]').forEach(function (b) { b.onclick = function () {
      var n = BY_ID[b.dataset.fill]; afterRoute = { k: 'scan', f: function () { handle('CMD-PUTAWAY'); paChoose(n, n.pick); } }; location.hash = '#scan';
    }; });
  }

  // ---------- door work orders (owner 23 Nov 2026, Code.gs version 12) ----------
  // One label per net: WOMQD045-07/20 = door order 45, net 7 of 20, and the barcode is the same text. A label printed again
  // ends in -R2, -R3 ...; the older label then stops working. Steps: Cutting, Stitch base, Stitch sides, Final finishing, Packing
  // (each Received, then Done), then Rack-in (scan the net, then the box: it goes into stock the same way as IN).
  // A scan shows only the next step. Workers never see numbers per person; managers and the owner do.
  var WO_STEPS = ['Cutting', 'Stitch base', 'Stitch sides', 'Final finishing', 'Packing', 'Rack-in'], WO_RACK = 5, WO_V = 12, WO_MAX = 1000, WODEL_V = 13, WOMIX_V = 14, WOSHORT_V = 15, WOWIN_V = 27;
  // Where an order's nets go after Packing (owner 23 Nov 2026, Code.gs version 14). Rack and Top go into stock with a box scan;
  // FBA, Bulk and Hold are "Ready": kept apart, never in stock, until a manager moves them to the racks or they are shipped.
  var WO_PURP = [['Rack', 'Rack boxes (adds to stock)'], ['Top', 'Top of the racks (adds to stock)'], ['FBA', 'FBA shipment (not in stock)'], ['Bulk', 'Bulk buyer (not in stock)'], ['Hold', 'Hold, keep aside (not in stock)']];
  function woApart(p) { return p === 'FBA' || p === 'Bulk' || p === 'Hold' || p === 'Custom'; }
  // ---- custom size orders (owner 2 Dec 2026, Code.gs version 17, pilot): orders the team keeps in their order sheet. One work order per
  // customer order (C6128 = website order #6128), one Small label per net. Net ID CU-<D|W>-<height>x<width>-<unit>-<colour>-<velcro>-<R|C>.
  // Barcode = the order number's digits + the net number in 3 digits (6128002 = #6128, net 2). Doors: the 5 door steps. Windows: Cutting,
  // Stitching, Packing. After Packing: Ready to ship (never stock), then Shipped.
  var CUS_V = 17, CW_V = 18, WOCLOSE_V = 19, CHG_V = 20, FIX_V = 25; // 25: the Fix pop-up and Fix rights // 18: one CW work order per send, take single nets out; 19: Mark complete
  function cwOn() { return !sheetOn() || (S.sheetV || 0) >= CW_V; }
  function cusOn() { return !sheetOn() || (S.sheetV || 0) >= CUS_V; }
  function cusNet(id) { var m = /^CU-([DW])-([\d.]+)x([\d.]+)-([A-Z]+)-([A-Z]+)-([\d.]+)-([RC])$/.exec(String(id || '')); return m ? { door: m[1] === 'D', h: m[2], w: m[3], unit: m[4], col: m[5], vel: m[6] === '0' ? '' : m[6], royal: m[7] === 'R' } : null; }
  function chgOn() { return !sheetOn() || (S.sheetV || 0) >= CHG_V; }
  function fixOn() { return !sheetOn() || (S.sheetV || 0) >= FIX_V; } // version 20: Change in the order sheet, CH labels, left-over nets
  function cusWin(id) { var c = cusNet(id); return !!(c && !c.door); }
  function cusTitle(c) { return c.door ? (c.royal ? 'PREMIUM DOOR NET' : 'CLASSIC DOOR NET') : 'CUSTOM WINDOW NET'; }
  function cusName(id) { var c = cusNet(id); return c ? (c.door ? (c.royal ? 'Premium door' : 'Classic door') : 'Window') + ' H ' + c.h + ' × W ' + c.w + ' ' + c.unit + ' · ' + c.col.charAt(0) + c.col.slice(1).toLowerCase() : id; }
  function woNetText(id) { var n = BY_ID[id]; return n ? netLabel(n) : cusName(id); }
  function cusBar(o, x) { if (x.code) return x.code; var c = o.custom || {}; return String(c.key || '') + woPad((c.off || 0) + x.no, 3); } // the barcode of a custom net
  // a CW order holds many customer orders (custom.subs); a pilot order C6128 holds one (the custom object itself)
  function cusSubs(o) { var c = o.custom; if (!c) return []; return c.subs || [Object.assign({ n0: o.qty }, c)]; }
  function cusSubOf(o, x) { var ss = cusSubs(o); if (!o.custom || !o.custom.subs) return ss[0] || {}; var b = cusBar(o, x); for (var i = 0; i < ss.length; i++) { var k = String(ss[i].key); if (b.length === k.length + 3 && b.indexOf(k) === 0) return ss[i]; } return {}; }
  function cusNo(o, x) { var sb = cusSubOf(o, x), b = cusBar(o, x); if (sb.nos && sb.nos[b]) return Number(sb.nos[b]); return Number(b.slice(-3)) - (sb.off || 0); } // net number over its customer order (a changed net keeps its number)
  function cusCh(o, x) { var sb = cusSubOf(o, x); return sb.chs && sb.chs[cusBar(o, x)] || 0; } // CH1, CH2 ...: the label of a changed net (version 20)
  function cusOldOf(code) { var hit = null, os = woState().orders; Object.keys(os).forEach(function (k) { cusSubs(os[k]).forEach(function (sb) { if (sb.old && sb.old[code]) hit = { code: sb.old[code], ch: (sb.chs || {})[sb.old[code]] || sb.ch || 1 }; }); }); return hit; }
  function cusCounts(o) { var d = 0, w = 0; woNetList(o).forEach(function (x) { if (cusWin(woNetId(o, x))) w++; else d++; }); return { d: d, w: w }; }
  function cusMixText(o) { var c = cusCounts(o); return (c.d ? c.d + ' door' + (c.d > 1 ? 's' : '') : '') + (c.d && c.w ? ', ' : '') + (c.w ? c.w + ' window' + (c.w > 1 ? 's' : '') : ''); }
  function woCusIds(o) { // the customer order numbers of a custom order in the Orders list: tap one to open the order
    var ids = cusSubs(o).map(function (c) { return c.id; }).filter(Boolean), more = ids.length - 6;
    return ids.length ? '<div class="small wo-cids">' + ids.slice(0, 6).map(function (id) { return '<button type="button" class="linkbtn" data-wo-open="' + esc(o.id) + '">' + esc(id) + '</button>'; }).join(' ') + (more > 0 ? ' +' + more + ' more' : '') + '</div>' : '';
  }
  function winStep(id) { return cusWin(id) || /^WN-/.test(String(id || '')); } // custom windows and window/exhaust stock nets (WOMQW): Cutting, Stitching, Packing
  function woWinOn() { return !sheetOn() || (S.sheetV || 0) >= WOWIN_V; } // window work orders and window pick list lines to production (Code.gs 27)
  function woStepName(id, s) { return winStep(id) && s === 1 ? 'Stitching' : WO_STEPS[s]; }
  function woStepsOf(id) { return winStep(id) ? [0, 1, 4] : [0, 1, 2, 3, 4]; } // the steps a net goes through before the last one
  function woMixOn() { return !sheetOn() || (S.sheetV || 0) >= WOMIX_V; }
  function woGoes(d, ref) { return (d === 'Custom' ? 'shipping to the customer,' : d === 'FBA' ? 'FBA' : d === 'Bulk' ? 'bulk buyer' : d === 'Hold' ? 'hold' : d === 'Top' ? 'top of the racks' : 'rack boxes') + (ref ? ' ' + ref : ''); }
  function woPurShort(o) { return o.purpose === 'Rack' || !o.purpose ? 'Rack' : o.purpose === 'Top' ? 'Top of racks' : o.purpose === 'Custom' ? (o.ref ? 'Customer ' + o.ref : 'Customers') : o.purpose === 'Bulk' ? 'Bulk buyer' + (o.ref ? ' · ' + o.ref : '') : o.purpose + (o.ref ? ' · ' + o.ref : ''); }
  function woNetId(o, x) { return (x && x.net) || o.net; }
  function woWhat(o) { var ls = o.lines || []; if (o.purpose === 'Custom' && o.custom && o.custom.subs) { var n = o.custom.subs.length; return 'Custom · ' + n + ' customer order' + (n > 1 ? 's' : '') + (o.nets ? ' · ' + cusMixText(o) : ''); } if (o.purpose === 'Custom') return 'Custom ' + (o.ref || '') + (ls.length > 1 ? ' · ' + ls.length + ' sizes' : ' · ' + cusName(ls[0] ? ls[0].net : o.net)); if (ls.length > 1) return ls.length + ' sizes'; var n = BY_ID[ls.length ? ls[0].net : o.net]; return n ? netLabel(n) : o.net; }
  var REJECT_REASONS = ['Torn or damaged', 'Cut wrong', 'Stitching wrong', 'Wrong size', 'Other'];
  var BACK_REASONS = ['Cut wrong', 'Stitching wrong', 'Finishing wrong', 'Other'];
  function woOn() { return !sheetOn() || (S.sheetV || 0) >= WO_V; }
  function woState() { S.wo = S.wo || { orders: {}, rights: { me: false, ids: [] }, daily: [] }; return S.wo; }
  function canOrders() { return can('Manager') || !!(S.wo && S.wo.rights && S.wo.rights.me); }
  function canFix() { return can('Manager') || !!(S.wo && S.wo.rights && S.wo.rights.fix); } // version 25: managers, and people a manager gave Fix rights
  function canOrdersPage() { return canOrders() || canFix(); }
  function woPad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function woParse(code) {
    var dg = /^\d{7,}$/.exec(String(code || '').trim());
    if (dg) { // a custom net: order number + net number
      var key = dg[0].slice(0, -3), g = Number(dg[0].slice(-3)), hit = null, os = woState().orders, cw = null;
      Object.keys(os).forEach(function (k) { var o = os[k]; if (!cw && o.custom && o.custom.subs && o.nets) Object.keys(o.nets).forEach(function (n) { if (o.nets[n].code === dg[0]) cw = { o: o, no: Number(n) }; }); });
      if (cw) return { base: dg[0], order: cw.o.id, no: cw.no, label: 1e6, cus: true }; // a net of a CW order: its barcode is its code
      Object.keys(os).forEach(function (k) { var o = os[k], c = o.custom; if (c && !c.subs && c.key === key && g > (c.off || 0) && g <= (c.off || 0) + o.qty) hit = o; });
      if (!hit) return { base: dg[0], order: '', no: 0, label: 1e6, cus: true };
      var no = g - (hit.custom.off || 0);
      return { base: woBase(hit, no), order: hit.id, no: no, label: 1e6, cus: true };
    }
    var m = /^(WOMQ[DW]\d{3,})-(\d+)\/(\d+)(?:-R(\d+))?$/.exec(String(code || '').trim().toUpperCase());
    return m ? { base: m[1] + '-' + m[2] + '/' + m[3], order: m[1], no: Number(m[2]), label: m[4] ? Number(m[4]) : 1 } : null;
  }
  function woBase(o, no) { var x = o.nets && o.nets[no]; if (x && x.code) return x.code; return o.id + '-' + woPad(no, Math.max(2, String(o.qty).length)) + '/' + o.qty; }
  function woCode(o, x) { if (x.code) return x.code; return woBase(o, x.no) + (x.label > 1 ? '-R' + x.label : ''); }
  function woShowCode(o, x) { if (o.purpose !== 'Custom') return woCode(o, x); var sb = cusSubOf(o, x); return (sb.id || o.ref || o.id) + ' · net ' + cusNo(o, x) + '/' + (sb.n0 || o.qty); } // what people read for a net
  function woFind(p) { var o = p && woState().orders[p.order], x = o && o.nets ? o.nets[p.no] : null; return x && woBase(o, p.no) === p.base ? { o: o, x: x } : null; }
  function woDate(iso) { var d = new Date(iso); return woPad(d.getDate(), 2) + woPad(d.getMonth() + 1, 2) + String(d.getFullYear()).slice(2); } // 231126 = 23 Nov 2026 (day first, owner 3 Dec 2026)
  function woWhen(iso) { if (!iso) return ''; var d = new Date(iso); return (isToday(iso) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
  function woSig(x) { return x.step + '|' + x.st; }
  function woWhere(x, o) { // where the net is, in plain words: "Waiting for Stitch sides · last step by Ramesh, 10:40"
    var who = x.by ? wname(x.by) + ', ' + woWhen(x.at) : '';
    if (x.st === 'racked') return 'On the rack' + (x.box ? (x.box === FLOOR2 ? ', on top of the rack' : ' in ' + x.box) : '') + (who ? ' · by ' + who : '');
    if (x.st === 'rejected') return 'Rejected' + (x.note ? ': ' + x.note : '') + (who ? ' · by ' + who : '');
    if (x.st === 'ready') return 'Ready for ' + woGoes(x.dest, x.ref) + ' · not in stock' + (who ? ' · by ' + who : '');
    if (x.st === 'shipped') return 'Shipped (' + woGoes(x.dest, x.ref) + ')' + (who ? ' · by ' + who : '');
    if (x.st === 'closed') return 'Completed by hand' + (who ? ' · by ' + who : '');
    if (x.st === 'recv') return 'At ' + woStepName(x.net, x.step) + ' · received by ' + who;
    if (x.step === WO_RACK && o && woApart(o.purpose)) return 'Packed · goes to ' + woGoes(o.purpose, o.ref) + (who ? ' · last step by ' + who : '');
    return 'Waiting for ' + woStepName(x.net, x.step) + (who ? ' · last step by ' + who : '');
  }
  function woNext(x, o) { // the one next step for this net
    if (x.st === 'wait' && x.step < WO_RACK) return { act: 'RECV', say: woStepName(x.net, x.step) + ': received' };
    if (x.st === 'recv') return { act: 'DONE', say: woStepName(x.net, x.step) + ': done' };
    if (x.st === 'wait' && x.step === WO_RACK) return o && woApart(o.purpose) ? { act: 'READY', say: 'Ready for ' + woGoes(o.purpose, o.ref) } : { act: 'RACKIN', say: 'Rack-in' };
    if (x.st === 'ready') return { act: 'SHIP', say: 'Shipped' };
    return null;
  }
  function woFromRemote(w) {
    var out = { orders: {}, rights: w.rights || { me: false, ids: [] }, daily: w.daily || [], left: w.left || [] };
    (w.orders || []).forEach(function (o) {
      var x = { id: o.id, net: o.net, qty: o.qty, created: o.created, by: o.by, due: o.due || '', state: o.state, finished: o.finished || '', racked: o.racked || 0, rejected: o.rejected || 0, note: o.note || '', nets: null,
        purpose: o.purpose || 'Rack', ref: o.ref || '', lines: o.lines && o.lines.length ? o.lines : [{ net: o.net, qty: o.qty }], ready: o.ready || 0, shipped: o.shipped || 0, wait: !!o.wait, owed: o.owed || 0, custom: o.custom || null };
      if (o.nets) { x.nets = {}; o.nets.forEach(function (a) { x.nets[a[0]] = { no: a[0], step: a[1], st: a[2], by: a[3], at: a[4], box: a[5], label: a[6] || 1, rw: a[7] || 0, db: (a[8] || []).slice(), note: a[9] || '', net: a[10] || o.net, dest: a[11] || '', ref: a[12] || '', code: /^\d{7,}$/.test(a[13] || '') ? a[13] : '' }; }); }
      if (x.nets) x.closed = Object.keys(x.nets).filter(function (k) { return x.nets[k].st === 'closed'; }).length; // completed by hand (v19)
      seeNets(x.lines.map(function (l) { return l.net; })); // a window size not on the racks: its net is made on first use
      out.orders[o.id] = x;
    });
    return out;
  }
  function woNetList(o) { return o.nets ? Object.keys(o.nets).map(function (k) { return o.nets[k]; }).sort(function (a, b) { return a.no - b.no; }) : []; }
  function woCount(o) { // racked, rejected, ready, shipped; done when no net is left in production
    if (!o.nets) return;
    var l = woNetList(o), c = function (st) { return l.filter(function (x) { return x.st === st; }).length; };
    o.racked = c('racked'); o.rejected = c('rejected'); o.ready = c('ready'); o.shipped = c('shipped'); o.closed = c('closed');
    var done = l.length && o.racked + o.rejected + o.ready + o.shipped + o.closed === l.length;
    if (done && o.state !== 'done') { o.state = 'done'; o.finished = now(); } else if (!done) { o.state = 'open'; o.finished = ''; }
  }
  function woLocal(x, act, who, e, o) { // the same change the sheet makes, so this phone shows it at once (also offline)
    if (act === 'RECV') x.st = 'recv';
    else if (act === 'DONE') { x.db[x.step] = who; x.step = winStep(x.net) && x.step === 1 ? 4 : x.step + 1; x.st = 'wait'; }
    else if (act === 'RACKIN') { x.step = 6; x.st = 'racked'; x.box = e.loc; x.dest = e.loc === FLOOR2 ? 'Top' : 'Rack'; }
    else if (act === 'READY') { x.step = 6; x.st = 'ready'; x.dest = e.dest; x.ref = cusNet(x.net) ? x.ref || (o && o.ref) || '' : e.ref != null ? e.ref : (o && o.purpose === e.dest ? o.ref || '' : ''); }
    else if (act === 'SHIP') x.st = 'shipped';
    else if (act === 'REJECT') { x.st = 'rejected'; x.note = e.reason; }
    else if (act === 'BACK') { for (var k = e.to; k < 5; k++) x.db[k] = ''; x.step = e.to; x.st = 'wait'; x.rw = (x.rw || 0) + 1; x.note = e.reason; }
    x.by = who; x.at = now();
  }
  function woLate(o) { return o.state !== 'done' && o.due && new Date(o.due).getTime() < Date.now(); }
  function woOpen() { return Object.keys(woState().orders).map(function (k) { return S.wo.orders[k]; }).filter(function (o) { return o.state !== 'done'; }); }
  function woApartList() { // packed nets kept apart (FBA, bulk buyer, hold): not stock. One group per place + shipment ID, nets per size
    var g = {};
    Object.keys(woState().orders).forEach(function (k) { var o = S.wo.orders[k]; woNetList(o).forEach(function (x) {
      if (x.st !== 'ready') return;
      var key = x.dest + '|' + (x.ref || ''), r = g[key] = g[key] || { dest: x.dest, ref: x.ref || '', orders: {}, nets: {}, n: 0 };
      r.orders[o.id] = 1; r.nets[woNetId(o, x)] = (r.nets[woNetId(o, x)] || 0) + 1; r.n++;
    }); });
    return Object.keys(g).sort().map(function (k) { return g[k]; });
  }
  function woApartCard() { // Dashboard and Stock: "Ready for FBA FBA15XYZ: 230x140 Brown 9 ..." (never part of the stock numbers)
    var l = woApartList(); if (!l.length) return '';
    return '<div class="card wo-apart"><h3>Packed, not in stock</h3><div class="small muted">Work order nets kept apart. They are not in the stock numbers. A manager can move them to the racks on the Work orders page.</div>' +
      l.map(function (g) { return '<div class="wo-ag"><b>Ready for ' + esc(woGoes(g.dest, g.ref)) + '</b>: ' + g.n + ' net' + (g.n > 1 ? 's' : '') + ' <span class="small muted">(' + Object.keys(g.orders).sort().map(esc).join(', ') + ')</span><div class="small">' +
        Object.keys(g.nets).sort().map(function (id) { var n = BY_ID[id]; return (n ? '<span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) : esc(id)) + ' <b>' + g.nets[id] + '</b>'; }).join(' · ') + '</div></div>'; }).join('') + '</div>';
  }
  // ---- pick list short → production (owner 2 Dec 2026, Code.gs version 15): a manager sends nets of one size + colour from the
  // pick list. It makes a rack order, labels not printed yet; more for the same size + colour join it until its labels are printed.
  function woShortOn() { return can('Manager') && (!sheetOn() || (S.sheetV || 0) >= WOSHORT_V); }
  function woOwedLeft(o) { return Math.max(0, (o.owed || 0) - (o.racked || 0)); } // owed nets not on the rack yet
  function woWaiting() { return woOpen().filter(function (o) { return o.wait; }); } // labels not printed yet
  function woPending() { return sheetOn() ? (S.queue || []).filter(function (e) { return e.type === 'WOSHORT'; }) : []; } // not sent yet (no internet)
  function woShortSend(n, qty, owed) {
    var due = new Date(Date.now() + 2 * 864e5); due.setMinutes(0, 0, 0);
    var ev = addLog({ type: 'WOSHORT', who: sess.emp, net: n.id, netName: netLabel(n), qty: qty, owed: Math.min(owed, qty), due: due.toISOString(), note: 'Pick list short: ' + qty + ' ' + netLabel(n) + ' to production' + (owed ? ' · ' + Math.min(owed, qty) + ' owed' : '') });
    if (!sheetOn()) woShortLocal(ev); // no sheet (test or demo): the same as the sheet does, on this device
    save();
  }
  function woShortLocal(ev) {
    var hit = woWaiting().filter(function (o) { return o.net === ev.net && o.qty + ev.qty <= WO_MAX; }).pop();
    if (!hit) {
      var nid = woNextLocal(/^WN-/.test(ev.net));
      hit = S.wo.orders[nid] = { id: nid, net: ev.net, qty: 0, created: now(), by: wname(sess.emp), due: ev.due || '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0,
        note: 'Pick list short', purpose: 'Rack', ref: '', lines: [{ net: ev.net, qty: 0 }], nets: {}, wait: true, owed: 0 };
    }
    for (var k = hit.qty + 1; k <= hit.qty + ev.qty; k++) hit.nets[k] = { no: k, step: 0, st: 'wait', by: '', at: '', box: '', label: 1, rw: 0, db: ['', '', '', '', ''], note: '', net: ev.net, dest: '', ref: '' };
    hit.qty += ev.qty; hit.lines = [{ net: ev.net, qty: hit.qty }]; hit.owed = (hit.owed || 0) + (ev.owed || 0);
    return hit;
  }
  function woNextLocal(win) { var pre = win ? 'WOMQW' : 'WOMQD', no = Object.keys(woState().orders).reduce(function (a, k) { return k.indexOf(pre) === 0 ? Math.max(a, parseInt(k.slice(5), 10) || 0) : a; }, 0); return pre + woPad(no + 1, 3); } // no sheet (test or demo)
  function woMarkPrinted(o) { // labels of an order printed: no more nets join it
    if (!o.wait) return; o.wait = false;
    addLog({ type: 'WOPRINTED', who: sess.emp, order: o.id, qty: o.qty, net: o.net, note: 'Labels printed: ' + o.qty + ' · ' + o.id }); save();
  }
  function woWaitNote() { // Dashboard: orders sent from a pick list that still need their labels
    var ws = woWaiting(); if (!ws.length || !canOrders()) return '';
    return '<div class="note wo-wnote"><b>Labels to print:</b> ' + ws.map(function (o) { var n = BY_ID[o.net]; return esc(o.id) + ' ' + esc(n ? netLabel(n) : woWhat(o)) + ' ' + o.qty; }).join(', ') + '. <a href="#orders">Work orders</a></div>';
  }
  function woLabelsCard() { // Work orders page: orders from pick list short lines, waiting for their labels
    var ws = woWaiting(), pend = woPending(); if (!ws.length && !pend.length) return '';
    function row(o) { var n = BY_ID[o.net], ow = woOwedLeft(o);
        return '<div class="row wo-wrow" style="justify-content:space-between;align-items:center"><div><code>' + esc(o.id) + '</code> ' + (n ? '<span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) : esc(woWhat(o))) + ' · <b>' + o.qty + '</b> nets' +
          (ow ? ' · <b>' + ow + ' owed</b>' : '') + '<div class="small muted">' + esc(o.note || '') + ' · ' + esc(woWhen(o.created)) + ' · ' + esc(o.by || '') + '</div></div>' +
          '<div class="row"><button type="button" class="btn primary" data-wo-lbl="' + esc(o.id) + '">Print ' + o.qty + ' labels</button>' + (can('Manager') && woDelOn() ? '<button type="button" class="btn" data-wo-lbldel="' + esc(o.id) + '">Delete</button>' : '') + '</div></div>'; }
    return '<div class="card wo-wait"><h3>Labels to print' + (ws.length ? ' <span class="small muted">' + ws.length + '</span>' : '') + '</h3>' + ws.slice(0, 5).map(row).join('') +
      (ws.length > 5 ? '<details class="wo-wmore"><summary>Show ' + (ws.length - 5) + ' more</summary>' + ws.slice(5).map(row).join('') + '</details>' : '') + // long lists fold (owner 19 Dec 2026)
      (pend.length ? '<div class="small"><b>Waiting for internet:</b> ' + pend.map(function (e) { return esc(e.netName || e.net) + ' ' + e.qty; }).join(', ') + '. The order number comes when it is sent.</div>' : '') + '</div>';
  }
  // Rack-in box: doors the first box with room, else the top; windows have no box size (owner 19 Dec 2026): always the pick box
  function woBoxFor(n) { if (n.pick === FLOOR2) return FLOOR2; if (isWin(n)) return n.pick; var hs = homeOf(n); for (var i = 0; i < hs.length; i++) if (counted(hs[i], n.id) < boxCap(hs[i], n.id)) return hs[i]; return FLOOR2; } // first box with room, else the top

  // ---- labels: Small 50 x 25 mm (or Large 4 x 6 in): size and colour, barcode, the code and the date. Nothing else. ----
  function woLabel(o, x) {
    if (o.purpose === 'Custom') return cusLabel(o, x);
    var n = BY_ID[woNetId(o, x)] || winNet(woNetId(o, x)), code = woCode(o, x), el = document.createElement('div');
    if (n && isWin(n)) { // WOMQW (window racks, phase 3): title, velcro roll in bold, size + colour, barcode, code and date. Small 50 x 25 only.
      el.className = 'lbl lbl-wo wow';
      el.innerHTML = '<div class="ww-top"><span class="ww-t">' + (n.type === 'Exhaust' ? 'EXHAUST NET' : 'WINDOW NET') + '</span><span class="ww-vel">' + esc(winVelcro(n)) + '</span></div>' +
        '<div class="wl-net"><span class="wl-size">' + esc(szText(n.size)) + '</span> <span class="wl-col">' + esc(n.color.toUpperCase()) + '</span></div>' +
        '<svg class="bc"></svg><div class="wl-code"><span>' + esc(code) + '</span><span>' + esc(woDate(o.created)) + '</span></div>';
      barcode(el.querySelector('.bc'), code, null, '7mm');
      return el;
    }
    el.className = 'lbl lbl-wo';
    el.innerHTML = '<div class="wl-net"><span class="wl-size">' + esc(n ? szText(n.size) : woNetId(o, x)) + '</span> <span class="wl-col">' + esc(n ? n.color.toUpperCase() : '') + '</span></div>' +
      '<svg class="bc"></svg><div class="wl-code"><span>' + esc(code) + '</span><span>' + esc(woDate(o.created)) + '</span></div>';
    barcode(el.querySelector('.bc'), code, null, '9mm');
    return el;
  }
  function woPrint(o, list, done) { cusPrint(list.map(function (x) { return woLabel(o, x); }), done); } // work order net labels: Small only (owner 3 Dec 2026)
  // One Print button (owner 23 Dec 2026): labels that hold door AND window nets first ask Both, Doors or Windows; one kind prints straight away.
  // Each kind keeps the order it always printed in.
  function netIsDoor(o, x) { var id = woNetId(o, x), c = cusNet(id); if (c) return c.door; var n = BY_ID[id] || winNet(id); return !n || !isWin(n); }
  function woPrintPairs(pairs, done) { // pairs: [[order, net], ...]
    var doors = pairs.filter(function (p) { return netIsDoor(p[0], p[1]); }).length, wins = pairs.length - doors;
    var go = function (k) { var l = pairs.filter(function (p) { return k === 'both' || (k === 'door') === netIsDoor(p[0], p[1]); }); cusPrint(l.map(function (p) { return woLabel(p[0], p[1]); }), done); };
    if (!doors || !wins) { go('both'); return; }
    askPrintKind(doors, wins, go);
  }
  // The pop-up stays open after Doors or Windows is printed (team ask, 30 Dec 2026): print Doors, then Windows, then Done. Both closes it.
  function askPrintKind(doors, wins, go) {
    var old = document.getElementById('kindAsk'); if (old) old.remove();
    var el = document.createElement('div'), done = {}; el.className = 'pop'; el.id = 'kindAsk';
    var paint = function () {
      var any = Object.keys(done).length;
      el.innerHTML = '<div class="pop-card lbl-ask" role="dialog" aria-modal="true" aria-label="Which labels"><h3>Which labels do you want to print?</h3><div class="lbl-ask-b">' +
        [['both', 'Both', (doors + wins) + ' labels, doors and windows'], ['door', 'Doors', doors + ' door label' + (doors > 1 ? 's' : '')], ['win', 'Windows', wins + ' window label' + (wins > 1 ? 's' : '')]].map(function (b, i) {
          return '<button type="button" class="btn' + (!any && !i ? ' primary' : '') + (done[b[0]] ? ' lbl-done' : '') + '" data-pk="' + b[0] + '"><b>' + b[1] + (done[b[0]] ? ' ✓' : '') + '</b><span>' + (done[b[0]] ? 'Printed · tap to print again' : b[2]) + '</span></button>'; }).join('') +
        '</div><button type="button" class="btn dark pop-x" data-pk="">' + (any ? 'Done' : 'Cancel') + '</button></div>';
    };
    paint(); document.body.appendChild(el); document.body.classList.add('pop-on');
    el.onclick = function (e) {
      var b = e.target.closest('[data-pk]'); if (!b && e.target !== el) return;
      if (b && b.dataset.pk && b.dataset.pk !== 'both') { done[b.dataset.pk] = 1; paint(); go(b.dataset.pk); return; } // Both prints everything: nothing left to choose
      el.remove(); document.body.classList.remove('pop-on'); if (b && b.dataset.pk) go(b.dataset.pk);
    };
  }
  // a custom net's label, Small 50 x 25 mm only (owner 2 Dec 2026): title, order number + net number, barcode, size with unit and colour,
  // shipment date and velcro roll size (windows). Solid black.
  function cusLabel(o, x) {
    var c = cusNet(woNetId(o, x)) || {}, cu = cusSubOf(o, x), el = document.createElement('div'), bar = cusBar(o, x), sd = cusShipShort(cu.ship);
    el.className = 'lbl lbl-cus';
    el.innerHTML = '<div class="cl-top"><span class="cl-title">' + (o.custom && o.custom.trial ? 'TRIAL ' : '') + esc(cu.amz ? 'WINDOW NET' : cusTitle(c)) + (cu.rep ? ' · R' + cu.rep : '') + (cusCh(o, x) ? ' · CH' + cusCh(o, x) : '') + '</span><span class="cl-no">' + cusNo(o, x) + '/' + (cu.n0 || o.qty) + '</span></div>' +
      '<div class="cl-id">' + esc(cu.id || o.ref || '') + '</div><svg class="bc"></svg>' +
      '<div class="cl-size">H ' + esc(c.h) + ' × W ' + esc(c.w) + ' ' + esc(c.unit) + ' · ' + esc(c.col) + '</div>' +
      '<div class="cl-foot">' + (sd ? '<span class="cl-date">' + esc(sd) + '</span>' : '') + (c.vel ? '<span class="cl-vel">' + esc(c.vel) + '</span>' : '') + '</div>'; // ship date as day + month (3 Dec) and the velcro roll size, both bold at the first-version size, no words (owner 4 Dec 2026)
    barcode(el.querySelector('.bc'), bar, null, '6.5mm');
    return el;
  }
  function cusShipShort(s) { // "Thu, 3 December, 2026" or 03/12/2026 -> "3 Dec"
    s = String(s || ''); var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], m = /(\d{1,2})\s+([A-Za-z]{3})/.exec(s), d = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
    if (m) return +m[1] + ' ' + m[2].charAt(0).toUpperCase() + m[2].slice(1, 3).toLowerCase();
    return d && M[+d[2] - 1] ? +d[1] + ' ' + M[+d[2] - 1] : '';
  }
  function cusPrint(nodes, done) { if (!nodes.length) return; printNow(nodes, 'S', done); } // work order and custom net labels: always Small 50 x 25, no size question

  // ---- the scan station: a WO label shows the net, where it is, and the one next step ----
  function woScan(code) {
    if (!woOn()) { fb(OLD_SHEET + 'work order labels cannot be scanned yet.', 'bad'); return; }
    var p = woParse(code);
    if (!p) { fb('<b>' + esc(code) + '</b> is not a work order label.', 'bad'); return; }
    var f = woFind(p);
    if (!f && p.cus && !p.order && cusOldOf(code)) { var ol = cusOldOf(code); fb('<b>Changed.</b> ' + esc(code) + ' is an old label: the customer changed this net. Use the <b>CH' + ol.ch + '</b> label (' + esc(ol.code) + '). ' + tipBtn('CUSOLD'), 'bad'); return; }
    if (!f && p.cus && !p.order) { fb('<b>' + esc(code) + '</b> is not a net on this phone. A custom size label? Wait a few seconds and scan it again.', 'bad'); if (sheetOn()) pull(); return; }
    if (!f) { fb('Work order net <b>' + esc(p.base) + '</b> is not on this phone yet. Wait a few seconds and scan it again. Still the same? Its work order may have been deleted: give the net to the manager.', 'bad'); if (sheetOn()) pull(); return; }
    if (p.label < f.x.label) { fb('<b>Old label.</b> ' + esc(code) + ' was printed again, so it no longer works. Use the new label: <b>' + esc(woCode(f.o, f.x)) + '</b>.', 'bad'); return; }
    sess.mode = null; sess.bc = null; sess.net = null; sess.await = null; sess.pa = null;
    sess.woc = { code: code, p: p };
    woCard(false);
  }
  function woCard(problem) {
    var adj = document.getElementById('adjust'), c = sess.woc, f = c && woFind(c.p); if (!adj || !f) return;
    var o = f.o, x = f.x, n = BY_ID[woNetId(o, x)], nx = woNext(x, o), h = '<div class="pa pa-card wo-card"><div class="pa-net"><span class="sw sw-' + esc(n ? n.color : '') + '"></span>' + esc(n ? netLabel(n).replace('x', ' × ') : woNetText(woNetId(o, x))) + '</div>' +
      '<div class="wo-code">' + esc(woShowCode(o, x)) + '</div><div class="wo-now">' + esc(woWhere(x, o)) + '</div>';
    sess.await = null;
    // the last step after Packing follows where the order goes (the worker can change it); a manager can move a ready net to the racks
    var last = x.st === 'wait' && x.step === WO_RACK, moving = x.st === 'ready' && c.move && can('Manager'), dest = moving ? (c.dest === 'Top' ? 'Top' : 'Rack') : (c.dest || o.purpose || 'Rack');
    var pick = o.purpose === 'Custom' ? '' : '<button type="button" class="linkbtn wo-pl" data-wo-where="1">Going somewhere else?</button>';
    if (problem) {
      h += '<div class="pa-step">What is wrong?</div><button type="button" class="act wo-rej" data-wo-rej="1">Reject: the net is damaged</button>' +
        (x.step > 0 ? '<div class="pa-step">Send back for rework to</div><div class="acts-g">' + woStepsOf(x.net).filter(function (k) { return k < Math.min(x.step, WO_RACK); }).map(function (k) { return '<button type="button" class="act" data-wo-back="' + k + '">' + esc(woStepName(x.net, k)) + '</button>'; }).join('') + '</div>' : '') +
        '<button type="button" class="act ghost" data-wo-card="1">Back</button>';
    } else if ((last || moving) && c.choose) {
      h += '<div class="pa-step">Where is this net going?</div><div class="acts-g wo-dests">' + WO_PURP.filter(function (p) { return !moving || !woApart(p[0]); }).map(function (p) { return '<button type="button" class="act' + (p[0] === dest ? ' wo-go' : '') + '" data-wo-dest="' + p[0] + '">' + esc(p[1]) + '</button>'; }).join('') + '</div>' +
        '<button type="button" class="act ghost" data-wo-card="1">Back</button>';
    } else if ((last || moving) && !woApart(dest)) {
      var box = dest === 'Top' ? FLOOR2 : woBoxFor(n), top = box === FLOOR2;
      sess.await = 'woloc';
      h += (moving ? '<div class="wo-help">Moving it to the racks <b>adds it to stock</b>.</div>' : '') + (woOwedLeft(o) ? '<div class="wo-owed"><b>' + woOwedLeft(o) + ' owed, ship first.</b> A pick list is short of this net.</div>' : '') +
        '<div class="pa-go">' + (top ? (n && n.pick === FLOOR2 ? 'Put it on the ' + esc(topWhere(n)) : dest === 'Top' ? 'Put it on top of the rack' : 'Boxes are full: put it on top of the rack') : 'Put it in box') + '</div>' + (top ? '' : '<div class="pa-loc">' + esc(box) + '</div><div class="pa-hint">' + esc(locHint(box)) + '</div>') +
        '<div class="pa-step">Then scan the box label ' + tipBtn('WORACK') + '</div>' +
        (top ? '<button type="button" class="act wo-go" data-wo-box="' + FLOOR2 + '">Put on top of the rack</button>' : '<button type="button" class="act ghost" data-wo-box="' + esc(box) + '">No label to scan? Tap: in ' + esc(box) + '</button><button type="button" class="act ghost" data-wo-box="' + FLOOR2 + '">Box full? Put it on top of the rack</button>') +
        (moving ? '' : pick);
    } else if (last) { // FBA, bulk buyer or hold: kept apart, not in stock
      var ref = dest === o.purpose ? o.ref : '';
      h += '<div class="pa-go">Ready for ' + esc(woGoes(dest, '')) + '</div>' + (ref ? '<div class="pa-loc">' + esc(ref) + '</div>' : '') +
        '<div class="wo-help">Packed this net? Tap <b>Ready</b> and keep it with the other nets for ' + esc(woGoes(dest, ref)) + '. It does <b>not</b> go into stock. ' + tipBtn('WOREADY') + '</div>' +
        '<button type="button" class="act wo-go" data-wo="READY" data-dest="' + dest + '">Ready for ' + esc(woGoes(dest, ref)) + '</button>' + pick;
    } else if (x.st === 'ready') {
      h += '<div class="wo-help">Has this net left the warehouse for ' + esc(woGoes(x.dest, x.ref)) + '? Tap <b>Shipped</b>. Still here? Leave it. ' + tipBtn('WOSHIP') + '</div>' +
        '<button type="button" class="act wo-go" data-wo="SHIP">Shipped</button>' +
        (can('Manager') && o.purpose !== 'Custom' ? '<button type="button" class="act ghost" data-wo-move="1">Manager: move it to the racks (adds to stock)</button>' : '');
    } else if (nx) {
      h += '<div class="wo-help">' + woHelp(x) + ' ' + tipBtn(nx.act === 'RECV' ? 'WORECV' : 'WODONE') + '</div>' +
        '<button type="button" class="act wo-go" data-wo="' + nx.act + '">' + esc(nx.say) + '</button>';
    }
    if (x.st === 'wait' || x.st === 'recv') h += problem || c.choose ? '' : '<button type="button" class="linkbtn wo-pl" data-wo-prob="1">Problem with this net?</button>';
    else if (x.st !== 'ready') h += '<div class="small">Nothing to scan here.' + (x.st === 'rejected' ? ' Ask the manager if it is fixed.' : '') + '</div>';
    adj.innerHTML = h + '</div>';
    adj.onclick = function (e) {
      var b = e.target.closest('[data-wo],[data-wo-box],[data-wo-prob],[data-wo-rej],[data-wo-back],[data-wo-card],[data-wo-where],[data-wo-dest],[data-wo-move]'); if (!b) return; e.stopPropagation();
      var d = b.dataset;
      if (d.wo) woDo(d.wo, d.dest ? { dest: d.dest } : {});
      else if (d.woBox) woRackScan(d.woBox);
      else if (d.woProb) woCard(true);
      else if (d.woCard) { c.choose = false; woCard(false); }
      else if (d.woWhere) { c.choose = true; woCard(false); }
      else if (d.woDest) { c.dest = d.woDest; c.choose = false; woCard(false); }
      else if (d.woMove) { c.move = true; c.dest = 'Rack'; woCard(false); }
      else if (d.woRej) { sess.await = 'reason'; paint(); fb('Why is it rejected? <b>Tap a reason.</b>', 'warn'); reasonPicker(REJECT_REASONS, function (r) { sess.await = null; woDo('REJECT', { reason: r }); }); }
      else if (d.woBack) { var to = +d.woBack; sess.await = 'reason'; paint(); fb('Back to <b>' + esc(woStepName(x.net, to)) + '</b>. Why? <b>Tap a reason.</b>', 'warn'); reasonPicker(BACK_REASONS, function (r) { sess.await = null; woDo('BACK', { to: to, reason: r }); }); }
      if (!TOUCH) refocus();
    };
    fb(esc(woNetText(woNetId(o, x))) + ' · ' + esc(woShowCode(o, x)) + '. ' + (problem ? 'Tap what is wrong.' : sess.await === 'woloc' ? 'Scan the box label.' : c.choose ? 'Tap where it is going.' : last ? 'Tap <b>Ready</b>.' : nx ? 'Tap <b>' + esc(nx.say) + '</b>.' : esc(woWhere(x, o)) + '.'), x.st === 'rejected' ? 'warn' : 'ok');
    paint(); showOnPhone('adjust');
  }
  function woHelp(x) { // one plain line for someone using the app for the first time
    var s = woStepName(x.net, x.step), nxt = winStep(x.net) && x.step === 1 ? 'Packing' : WO_STEPS[x.step + 1];
    if (x.st === 'wait') return 'Got this net for <b>' + esc(s) + '</b>? Tap <b>Received</b> now. When you have finished it, scan it again and tap <b>Done</b>.';
    return 'Finished <b>' + esc(s) + '</b> on this net? Tap <b>Done</b>. It then goes to <b>' + esc(nxt === 'Rack-in' ? 'the last step (box, or ready to ship)' : nxt) + '</b>. Not finished yet? Leave it.';
  }
  function woRackScan(code) {
    var c = sess.woc, f = c && woFind(c.p); if (!f) { sess.await = null; paint(); return; }
    var n = BY_ID[woNetId(f.o, f.x)];
    if (code !== FLOOR2 && homeOf(n).indexOf(code) < 0) { fb('<b>Wrong box.</b> ' + esc(code) + ' is not a box for ' + esc(netLabel(n)) + '. Put it in <b>' + esc(woBoxFor(n)) + '</b>' + (woBoxFor(n) === FLOOR2 ? ' (top of the rack)' : '') + '.', 'bad'); return; }
    woDo('RACKIN', { loc: code });
  }
  function woDo(act, e) {
    var c = sess.woc, f = c && woFind(c.p); if (!f) return;
    var o = f.o, x = f.x, id = woNetId(o, x), n = BY_ID[id], prev = clone(x), from = [x.step, x.st], step = x.step, moved = act === 'RACKIN' && x.st === 'ready';
    if (act === 'READY') e.dest = e.dest || o.purpose;
    var said = act === 'RECV' ? woStepName(id, step) + ': received' : act === 'DONE' ? woStepName(id, step) + ': done' : act === 'RACKIN' ? (moved ? 'Moved to the rack ' : 'Rack-in ') + (e.loc === FLOOR2 ? 'top of the rack' : e.loc) :
      act === 'READY' ? 'Ready for ' + woGoes(e.dest, e.dest === o.purpose ? o.ref : '') : act === 'SHIP' ? 'Shipped (' + woGoes(x.dest, x.ref) + ')' : act === 'REJECT' ? 'Rejected (' + e.reason + ')' : 'Back to ' + woStepName(id, e.to) + ' (' + e.reason + ')';
    var ev = { type: 'WOSTEP', who: sess.emp, code: c.code, order: o.id, act: act, from: from, net: id, note: said + ' · ' + woBase(o, x.no) };
    if (e.loc) ev.loc = e.loc; if (e.reason) ev.reason = e.reason; if (e.to != null) ev.to = e.to; if (e.dest) ev.dest = e.dest;
    var r = { wo: { order: o.id, no: x.no, prev: prev } };
    if (act === 'RACKIN') { // into stock the same way as IN: the total and the box number go up
      var st = {}; st[id] = -1; r.stock = st;
      r.boxes = e.loc !== FLOOR2 && isEmpty(e.loc) ? snapBoxes([e.loc]) : {};
      S.stock[id] = onHand(id) + 1;
      var sa = shelfAdd(e.loc, id, 1), pa = {}; if (sa) pa[sa.key] = sa; r.putAdd = pa;
      if (e.loc !== FLOOR2 && isEmpty(e.loc)) setBox(e.loc, { state: 'full', net: id, wo: o.id, made: null });
    }
    var owed = act === 'RACKIN' ? woOwedLeft(o) : 0; // nets a pick list is waiting for (this one counts)
    woLocal(x, act, sess.emp, e, o); woCount(o); o.wait = false;
    ev = addLog(ev); remember(ev, r); save();
    sess.woc = null; sess.await = null;
    var adj = document.getElementById('adjust'); if (adj) adj.innerHTML = '';
    fb('✓ <b>' + esc(said) + '</b> · ' + esc(woNetText(id)) + ' · ' + esc(o.purpose === 'Custom' ? woShowCode(o, x) : woBase(o, x.no)) + (act === 'RACKIN' ? ' · ' + onHand(id) + ' in stock' : act === 'READY' ? ' · not in stock' : '') + (owed ? '. <b>' + owed + ' owed, ship first.</b>' : '') + '. <b>Scan the next net.</b>', act === 'REJECT' || act === 'BACK' ? 'warn' : 'ok');
    paint();
  }

  // ---- Work orders page (managers, or whoever the manager gave label printing today) ----
  function woSizes(type) { // the sizes offered on the New work order form: doors, or window and exhaust sizes in rack order (small number first)
    if (type === 'Window') { var ws = []; NETS.filter(function (n) { return isWin(n) && !n.offRack && netVisible(n); }).forEach(function (n) { if (ws.indexOf(n.size) < 0) ws.push(n.size); });
      (window.WINDOW_TOP_SIZES || []).forEach(function (z) { if (ws.indexOf(z) < 0) ws.push(z); }); return ws.sort(function (a, b) { return rankCmp(winRank(a) || [0, 0, 0], winRank(b) || [0, 0, 0]); }); }
    return Array.from(new Set(NETS.filter(function (n) { return !isWin(n); }).map(function (n) { return n.size; }))).sort(function (a, b) { var x = a.split('x').map(Number), y = b.split('x').map(Number); return x[0] - y[0] || x[1] - y[1]; });
  }
  function woNetOf(size, color, type) {
    if (type === 'Window') { var m = /^\s*(\d+(?:\.\d+)?)\s*[×*xX]\s*(\d+(?:\.\d+)?)\s*(ft|feet)?\s*$/i.exec(String(size)), w = m ? winFrom(m[1], m[2], m[3] ? true : null, color) : null; return w && netVisible(w) ? w : null; }
    return NETS.filter(function (n) { return !isWin(n) && n.size === String(size).toLowerCase().replace(/\s*[×*x]\s*/, 'x') && n.color === color; })[0] || null;
  }
  function woLine(line, type) { // "210x150 Black 25", "210 x 150 BK 25", "MQDR-210x150-BK 25"; windows "90x120 Black 25", "MQ-120x90-BK 25", "3x4 ft White 40"
    var up = String(line).toUpperCase().replace(/×/g, 'X'), r = findNet(line, type || 'Door'), n = r.net;
    if (n) return { line: line, net: n, qty: r.qty || 0 };
    var z = type === 'Window' ? null : /(\d{3})\s*[X*]\s*(\d{2,3})/.exec(up);
    if (!n && z) { var col = /\b(BK|BLK|RB)\b/.test(up) ? 'Black' : /\b(BR|BRW|BRN|TBR)\b/.test(up) ? 'Brown' : /\b(GR|GRY|RG)\b/.test(up) ? 'Grey' : ''; if (col) n = woNetOf(z[1] + 'x' + z[2], col); }
    var rest = (z ? up.replace(z[0], ' ') : up).replace(/[A-Z]+-\S+/g, ' '), nums = rest.match(/\d+/g) || [];
    return { line: line, net: n, qty: nums.length ? parseInt(nums[nums.length - 1], 10) : 0 };
  }
  function woLines(text, type) { return String(text || '').split(/[\n,;]+/).map(function (s) { return s.trim(); }).filter(Boolean).map(function (l) { return woLine(l, type); }); }
  function woDueDefault() { var d = new Date(Date.now() + 2 * 864e5); d.setMinutes(0, 0, 0); return woLocalInput(d.toISOString()); }
  function woLocalInput(iso) { if (!iso) return ''; var d = new Date(iso); return d.getFullYear() + '-' + woPad(d.getMonth() + 1, 2) + '-' + woPad(d.getDate(), 2) + 'T' + woPad(d.getHours(), 2) + ':' + woPad(d.getMinutes(), 2); }
  function woDueText(o) { return o.due ? woWhen(o.due) : 'no due time'; }
  function woMake(lines, opt, msg, done) { // the sheet gives each order the next number, so making orders needs the internet (scans do not)
    if (lines.some(function (l) { return isWin(l.net); }) && !woWinOn()) { msg.textContent = OLD_SHEET + 'window work orders cannot be made yet.'; return; }
    // one order with all the lines (Code.gs version 14). An older script: each line is its own order, as before.
    var mix = woMixOn(), due = opt.due || '';
    var key = JSON.stringify([lines.map(function (l) { return [l.net.id, l.qty]; }), due, opt.purpose, opt.ref, opt.note]);
    if (!S.woReq || S.woReq.key !== key) S.woReq = { key: key, req: 'RQ-' + newId() }; // the same orders sent again never make them twice
    var ls = lines.map(function (l) { return { net: l.net.id, netName: netLabel(l.net), qty: l.qty }; });
    var orders = mix ? [{ lines: ls, purpose: opt.purpose || 'Rack', ref: opt.ref || '', note: opt.note || '', due: due }] : ls.map(function (l) { return { net: l.net, netName: l.netName, qty: l.qty, due: due }; });
    function take(list) {
      list.forEach(function (o) {
        var lns = o.lines && o.lines.length ? o.lines : [{ net: o.net, qty: o.qty }];
        var x = { id: o.id, net: o.net || (lns.length === 1 ? lns[0].net : 'MIX'), qty: o.qty, created: o.created, by: o.by, due: o.due || '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0, note: o.note || '', purpose: o.purpose || 'Rack', ref: o.ref || '', lines: lns, nets: {} };
        var k = 0; lns.forEach(function (l) { for (var c = 0; c < l.qty; c++) { k++; x.nets[k] = { no: k, step: 0, st: 'wait', by: '', at: '', box: '', label: 1, rw: 0, db: ['', '', '', '', ''], note: '', net: l.net, dest: '', ref: '' }; } });
        woState().orders[o.id] = x; });
      S.woReq = null; save(); done(list.map(function (o) { return S.wo.orders[o.id]; }));
    }
    if (!sheetOn()) { // not connected (test or demo): number them on this device
      take(orders.map(function (o) { var q = o.lines ? o.lines.reduce(function (a, l) { return a + l.qty; }, 0) : o.qty, f = o.lines ? o.lines[0].net : o.net, id = woNextLocal(/^WN-/.test(f)); woState().orders[id] = { id: id, nets: {} }; return Object.assign({ id: id, created: now(), by: wname(sess.emp) }, o, { qty: q }); })); return;
    }
    msg.textContent = 'Making the order…';
    sheetCall({ action: 'wocreate', req: S.woReq.req, station: S.settings.station || '', orders: orders }).then(function (d) {
      if (!d.ok) { msg.textContent = d.auth ? 'Please sign in again.' : (d.error || 'Not saved.'); return; }
      take(d.orders);
    }).catch(function () { msg.textContent = 'No internet: the order was not made. Making an order needs the internet, because each order gets the next number. Scanning nets works without it. Try again when you are online.'; });
  }

  // ---- Custom size orders card (Work orders page): reads the order sheet, a manager ticks orders and sends them to production ----
  var cusView = { data: null, tick: {}, busy: false, msg: '', lo: {}, done: null };
  function cusCardHtml() {
    if (!sheetOn() || !cusOn() || !canOrdersPage()) return '';
    return '<div class="card cus-card" id="cusCard"><div class="row" style="justify-content:space-between;align-items:center"><h3>Custom size orders</h3><button type="button" class="btn" id="cusLoad">Check the order sheet</button></div>' +
      '<div class="small muted">Orders marked <b>Ready</b> (or <b>Change</b> when the customer changed a sent order) in the Production column of the order sheet. Tick them and send them to production' + (cwOn() ? ' together as one custom work order (CW001, CW002 …)' : '') + ': one label per net.</div>' +
      (chgOn() ? '<div class="small cus-how">Customer changed size, colour or date: write <b>Change</b> ' + tipBtn('CUSCHANGE') + ' · A net to make again: write <b>Replacement</b> ' + tipBtn('CUSREPL') + '</div>' : '') + '<div id="cusBox"></div></div>';
  }
  function cusLoad(after) { // after: a message to keep once the sheet is read again (what was just done)
    if (typeof after !== 'string') after = '';
    cusView.busy = true; cusView.msg = (after ? after + ' ' : '') + 'Reading the order sheet…'; cusPaint();
    fetch(sheetUrl() + '?t=' + encodeURIComponent(S.auth.t) + '&custom=1').then(function (r) { return r.json(); }).then(function (d) {
      cusView.busy = false; cusView.msg = d.ok ? after : (d.auth ? 'Please sign in again.' : d.error || 'Could not read the order sheet.'); cusView.data = d.ok ? d : { admin: !!d.admin, orders: [], tabs: d.tabs || [], tabErr: [] };
      Object.keys(cusView.tick).forEach(function (k) { if (!(d.orders || []).some(function (o) { return cusPickKey(o) === k && !o.problems.length; })) delete cusView.tick[k]; });
      cusPaint();
    }).catch(function () { cusView.busy = false; cusView.msg = 'No internet: the order sheet can only be read online.'; cusPaint(); });
  }
  function cusPickKey(o) { return o.tab + '|' + o.row + '|' + o.id; }
  function cusLineText(l) { return (l.door ? (l.royal ? 'Premium door' : 'Classic door') : 'Window') + ' H ' + l.h + ' × W ' + l.w + ' ' + l.unit + ' · ' + String(l.col).charAt(0) + String(l.col).slice(1).toLowerCase() + (l.qty > 1 ? ' · ' + l.qty + ' nets' : '') + (l.vel ? ' · velcro ' + l.vel : ''); }
  function cusPaint() {
    var box = document.getElementById('cusBox'); if (!box) return;
    var d = cusView.data, h = cusView.msg ? '<div class="small"><b>' + esc(cusView.msg) + '</b></div>' : '';
    if (d) {
      var os = d.orders || [], ok = os.filter(function (o) { return !o.problems.length && !o.change; }), bad = os.filter(function (o) { return o.problems.length; }), chs = os.filter(function (o) { return o.change && !o.problems.length; });
      var ticked = ok.filter(function (o) { return cusView.tick[cusPickKey(o)]; }), nets = ticked.reduce(function (a, o) { return a + o.total; }, 0);
      (d.tabErr || []).forEach(function (e) { h += '<div class="small"><b>' + esc(e) + '</b></div>'; });
      h += '<div class="small">' + ok.length + ' ready to send' + (chs.length ? ' · <b>' + chs.length + ' changed</b>' : '') + (bad.length ? ' · <b>' + bad.length + ' to fix in the sheet</b>' : '') + ' · ' + (d.hold ? '<button type="button" class="linkbtn" id="cusHold">' + d.hold + ' on hold</button>' : '0 on hold') + ' · ' + (d.sent || 0) + ' already sent</div>';
      if (ok.length && d.send !== false) h += '<label class="chk"><input type="checkbox" id="cusAll"' + (ticked.length === ok.length ? ' checked' : '') + '> Tick all</label>';
      h += os.map(function (o) {
        var k = cusPickKey(o), p = o.problems.length;
        if (o.change) return cusChangeHtml(o, k);
        return '<div class="cus-o' + (p ? ' cus-bad' : '') + '"><label class="cus-h">' + (p ? '<span class="pill p-bad">Fix</span>' : d.send === false ? '' : '<input type="checkbox" data-cus-tick="' + esc(k) + '"' + (cusView.tick[k] ? ' checked' : '') + '>') +
          ' <b>' + esc(o.id) + '</b>' + (o.rep ? ' <span class="pill p-warn">Replacement R' + o.rep + '</span> ' + tipBtn('CUSREPL') : '') + ' <span class="small">· ship ' + esc(cusShipShort(o.ship) || o.ship || '?') + ' · ' + o.total + ' net' + (o.total > 1 ? 's' : '') + ' · ' + esc(o.tab) + ' row ' + o.row + '</span></label>' +
          '<div class="small cus-l">' + o.lines.map(function (l) { return esc(cusLineText(l)); }).join('<br>') + '</div>' +
          (p ? '<div class="small cus-p">' + o.problems.map(function (x) { return '• ' + esc(x); }).join('<br>') + '</div>' : '') + cusLeftHtml(o, k) + '</div>';
      }).join('');
      if (!os.length && !(d.tabErr || []).length && !cusView.msg) h += '<div class="small muted">Nothing marked Ready that is not sent yet.</div>';
      if (ok.length && d.send !== false) h += '<div class="sticky-bar"><button type="button" class="btn primary" id="cusSend"' + (ticked.length ? '' : ' disabled') + '>' + (ticked.length ? 'Send ' + ticked.length + ' order' + (ticked.length > 1 ? 's' : '') + ' to production and print ' + nets + ' label' + (nets > 1 ? 's' : '') : 'Tick the orders to send') + '</button></div><div class="small muted">Labels print on the Small labels (50 × 25 mm). The sheet then says <b>Sent to production</b> in its App status column.</div>';
      if (d.admin) h += '<details class="cus-cfg"><summary class="small">Order sheet (admin)</summary><div class="small muted">Paste the link of the order sheet and the names of its tabs. The sheet must be in the office Google account.</div>' +
        '<label class="f wide">Link<input id="cusLink" autocomplete="off" placeholder="https://docs.google.com/spreadsheets/d/…"></label><label class="f wide">Tabs (one per line)<textarea id="cusTabs" rows="2">' + esc((d.tabs || []).join('\n')) + '</textarea></label>' +
        '<button type="button" class="btn" id="cusCfgS">Save</button><div class="small" id="cusCfgM"></div></details>';
    } else if (!cusView.busy) h += '<div class="small muted">Tap <b>Check the order sheet</b>.</div>';
    if (cusView.done && cusView.done.length) h = '<div id="cusChgDone"></div>' + h;
    if (newLook()) { // new look: the same 1-2-3 steps as the Amazon page
      var tk = d ? (d.orders || []).filter(function (o) { return !o.problems.length && !o.change && cusView.tick[cusPickKey(o)]; }).length : 0;
      h = nlSteps([['Check the order sheet', d ? 'done' : 'now'], ['Tick the orders (fix the red ones in the sheet)', tk ? 'done' : d ? 'now' : ''], ['Send to production and print labels', tk ? 'now' : '']]) + h;
    }
    box.innerHTML = h;
    box.querySelectorAll('[data-cus-tick]').forEach(function (b) { b.onchange = function () { if (b.checked) cusView.tick[b.dataset.cusTick] = 1; else delete cusView.tick[b.dataset.cusTick]; cusPaint(); }; });
    var all = document.getElementById('cusAll'); if (all) all.onchange = function () { (d.orders || []).forEach(function (o) { if (o.problems.length) return; if (all.checked) cusView.tick[cusPickKey(o)] = 1; else delete cusView.tick[cusPickKey(o)]; }); cusPaint(); };
    var send = document.getElementById('cusSend'); if (send) send.onclick = cusSend;
    var hb = document.getElementById('cusHold'); if (hb) hb.onclick = function () { cusHoldPop(d); };
    box.querySelectorAll('[data-cus-lo]').forEach(function (b) { b.onchange = function () { var a = b.dataset.cusLo.split('~'), m = cusView.lo[a[0]] = cusView.lo[a[0]] || {}; if (b.checked) m[a[1]] = 1; else delete m[a[1]]; }; });
    box.querySelectorAll('[data-cus-chg]').forEach(function (b) { b.onclick = function () { var o = (d.orders || []).filter(function (x) { return cusPickKey(x) === b.dataset.cusChg; })[0]; if (o) cusChangeDo(o); }; });
    box.querySelectorAll('[data-cus-fix]').forEach(function (b) { b.onclick = function () { var o = (d.orders || []).filter(function (x) { return cusPickKey(x) === b.dataset.cusFix; })[0]; if (o) cusFixPop(o); }; });
    var cd = document.getElementById('cusChgDone'); if (cd) cusOldNets(cd);
    var cs = document.getElementById('cusCfgS'); if (cs) cs.onclick = function () {
      var m = document.getElementById('cusCfgM'); m.textContent = 'Checking the sheet…';
      sheetCall({ action: 'cusconfig', link: document.getElementById('cusLink').value.trim(), tabs: document.getElementById('cusTabs').value.split(/\n+/) }).then(function (r) { m.textContent = r.ok ? 'Saved. Reading it now…' : (r.error || 'Not saved.'); if (r.ok) cusLoad(); }).catch(function () { m.textContent = 'No internet.'; });
    };
  }
  // "N on hold" opens the held orders with the reason from the order sheet's "Amazon seller Note" column (team ask, Code.gs v31). Read only.
  function cusHoldPop(d) {
    var old = document.getElementById('holdPop'); if (old) old.remove();
    var el = document.createElement('div'), hs = d.held; el.className = 'pop'; el.id = 'holdPop';
    el.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true" aria-label="Orders on hold"><h3>' + d.hold + ' on hold</h3>' +
      (!hs ? '<div class="small">The sheet script needs version 31 to show this list. Until then, look for Hold in the order sheet.</div>' :
        hs.map(function (o) {
          return '<div class="cus-o"><div><b>' + esc(o.id) + '</b> <span class="small">· ship ' + esc(cusShipShort(o.ship) || o.ship || '?') + ' · ' + o.total + ' net' + (o.total === 1 ? '' : 's') + ' · ' + esc(o.tab) + ' row ' + o.row + '</span></div>' +
            '<div class="small cus-l">' + o.lines.map(function (l) { return esc(cusLineText(l)); }).join('<br>') + '</div>' +
            '<div class="small hold-why">' + (o.note ? '<b>Why:</b> ' + esc(o.note) : '<span class="muted">No seller note</span>') + '</div></div>';
        }).join('')) +
      '<button type="button" class="btn dark pop-x" data-hx="1">Close</button></div>';
    document.body.appendChild(el); document.body.classList.add('pop-on');
    el.onclick = function (e) { if (e.target === el || e.target.closest('[data-hx]')) { el.remove(); document.body.classList.remove('pop-on'); } };
  }
  // ---- version 20: a customer changed an order after it was sent (Change in the Production column) ----
  // left-over custom nets (managers): where each sits, set the place, or scrap it. New orders that fit are offered them.
  function loCardHtml() {
    var l = (woState().left || []); if (!chgOn() || !can('Manager') || !l.length) return '';
    return '<details class="card lo-card"><summary><b>Left-over custom nets</b> <span class="small muted">' + l.length + ' kept</span></summary><div class="small muted">Made nets nobody needs now. A new custom order that fits (same size, or up to 2 inches bigger) is offered them when it is sent.</div>' +
      l.map(function (x, i) { return '<div class="lo-row"><div class="small"><b>' + esc(x.id || 'new') + '</b> · ' + esc(cusName(x.net)) + ' · made ' + esc(woWhen(x.made)) + (x.from ? ' · from ' + esc(x.from) : '') + ' · at <b>' + esc(x.place || 'place not set') + '</b></div>' +
        (x.id ? '<div class="row"><input data-lop="' + i + '" maxlength="40" placeholder="Scan or type where it is"><button type="button" class="btn" data-los="' + i + '">Save place</button><button type="button" class="btn" data-lox="' + i + '">Scrap</button></div>' : '') + '</div>'; }).join('') + '</details>';
  }
  function loWire() {
    var l = woState().left || [];
    app.querySelectorAll('[data-los]').forEach(function (b) { b.onclick = function () { var i = +b.dataset.los, x = l[i], v = (app.querySelector('[data-lop="' + i + '"]').value || '').trim().toUpperCase(); if (!x || !v) { toast('Scan or type where it is.'); return; }
      x.place = v; addLog({ type: 'WOLEFT', who: sess.emp, act: 'place', lo: x.id, place: v, net: x.net, note: 'Left-over ' + x.id + ' now at ' + v }); save(); toast('Saved: ' + x.id + ' at ' + v + '.'); viewOrders(); }; });
    app.querySelectorAll('[data-lox]').forEach(function (b) { b.onclick = function () { var i = +b.dataset.lox, x = l[i]; if (!x) return;
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to scrap ' + x.id; b.classList.add('danger'); return; }
      l.splice(i, 1); addLog({ type: 'WOLEFT', who: sess.emp, act: 'scrap', lo: x.id, net: x.net, note: 'Left-over scrapped: ' + x.id }); save(); toast(x.id + ' scrapped.'); viewOrders(); }; });
  }
  function cusChangeHtml(o, k) {
    var c = o.change, p = o.problems.length, fix = p && c.ask && fixOn(), me = fix && canFix();
    return '<div class="cus-o' + (p ? ' cus-bad' : ' cus-chg') + '"><div class="cus-h">' + (me ? '<button type="button" class="btn fix-b" data-cus-fix="' + esc(k) + '">Fix</button> ' + tipBtn('CUSFIX') : p ? '<span class="pill p-bad">Fix</span>' : '<span class="pill p-warn">Change CH' + c.ch + '</span> ' + tipBtn('CUSCHANGE')) + ' <b>' + esc(o.id) + '</b> <span class="small">· in ' + esc(c.cw) + ' · ' + esc(o.tab) + ' row ' + o.row + '</span></div>' +
      '<div class="small cus-l">' + (c.changed || []).map(function (x) { return 'Net ' + x.no + ': ' + esc(cusName(x.was)) + ' → <b>' + esc(cusName(x.now)) + '</b>'; }).concat((c.added || []).map(function (id) { return 'New net: <b>' + esc(cusName(id)) + '</b>'; }))
        .concat(c.ship ? ['Ship date: ' + esc(cusShipShort(c.ship.was) || c.ship.was) + ' → <b>' + esc(cusShipShort(c.ship.now) || c.ship.now) + '</b> (new labels for every net)'] : []).join('<br>') + '</div>' +
      (p ? '<div class="small cus-p">' + o.problems.map(function (x) { return '• ' + esc(x); }).join('<br>') + (me ? ' Tap <b>Fix</b>.' : fix ? ' A manager, or someone with Fix rights, fixes it here.' : '') + '</div>' : '<button type="button" class="btn primary" data-cus-chg="' + esc(k) + '">Make new labels</button>') + '</div>';
  }
  // ---- version 25: the Fix pop-up (team ask 14 Dec 2026). The sheet differs from what was sent, Production does not say Change:
  // decide here, no trip to the order sheet. Real change = the app writes Change in the sheet and prints the CH labels.
  function cusParts(id) { var c = cusNet(id); return c ? [c.door ? (c.royal ? 'Premium door' : 'Classic door') : 'Window', 'H ' + c.h, '× W ' + c.w, c.unit, '· ' + c.col.charAt(0) + c.col.slice(1).toLowerCase()] : [String(id)]; }
  function cusDiffHtml(was, now) { var a = cusParts(was), b = cusParts(now); return b.map(function (x, i) { return x === a[i] ? esc(x) : '<b>' + esc(x) + '</b>'; }).join(' '); }
  function cusFixPop(o) {
    var c = o.change, el = document.getElementById('cusFixPop');
    if (!el) { el = document.createElement('div'); el.id = 'cusFixPop'; el.className = 'pop'; document.body.appendChild(el); }
    var ch = c.changed || [], add = c.added || [], dateOnly = !ch.length && !add.length && !!c.ship;
    var started = ch.filter(function (x) { return (x.step || 0) > 0 || (x.st && x.st !== 'wait'); });
    var cut = started.filter(function (x) { var a = cusNet(x.was), b = cusNet(x.now); return a && b && a.door === b.door && a.col === b.col && a.unit === b.unit; }), redo = started.filter(function (x) { return cut.indexOf(x) < 0; });
    var nLab = dateOnly ? o.total : ch.length + add.length + (c.ship ? Math.max(0, (c.n || o.total) - ch.length) : 0);
    var st = { act: dateOnly ? 'change' : '', recut: '', why: dateOnly ? 'Customer asked' : '' };
    var whyFor = { change: 'Customer asked', mistake: 'Sheet error', repl: 'Amazon replacement' };
    function shortD(x) { return cusShipShort(x) || x || '?'; }
    var rows = ch.map(function (x) { return '<tr><td>Net ' + x.no + '</td><td>' + esc(cusName(x.was)) + '</td><td>' + cusDiffHtml(x.was, x.now) + '</td></tr>'; })
      .concat(add.map(function (id) { return '<tr><td>New net</td><td class="muted">none</td><td><b>' + esc(cusName(id)) + '</b></td></tr>'; }))
      .concat(c.ship ? ['<tr><td>Ship date</td><td>' + esc(shortD(c.ship.was)) + '</td><td><b>' + esc(shortD(c.ship.now)) + '</b></td></tr>'] : []).join('');
    function stepOf(x) { return x.st === 'wait' ? 'waiting for ' + WO_STEPS[x.step || 0] : x.st === 'recv' ? 'at ' + WO_STEPS[x.step || 0] : x.st; }
    function paint(msg) {
      var a = st.act, needCut = a === 'change' && cut.length, ok = a && st.why && (st.why !== 'Other' || (el.querySelector('#fxNote') || {}).value) && (!needCut || st.recut);
      var go = a === 'change' ? (dateOnly ? 'New date: print ' + nLab + ' new label' + (nLab > 1 ? 's' : '') : 'Real change: print ' + nLab + ' new label' + (nLab > 1 ? 's' : '')) : a === 'mistake' ? 'Sheet mistake: keep as sent' : a === 'repl' ? 'Replacement: keep as sent' : 'Pick what it is';
      el.innerHTML = '<div class="pop-card fix-card" role="dialog" aria-modal="true" aria-label="Fix ' + esc(o.id) + '">' +
        '<div class="pop-h"><div class="pop-net">Fix ' + esc(o.id) + '</div><div class="small">in ' + esc(c.cw) + ' · ' + esc(o.tab) + ' row ' + o.row + '</div></div>' +
        '<table class="fix-cmp"><colgroup><col class="fix-c0"><col><col></colgroup><thead><tr><th></th><th>Sent</th><th>Sheet now</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        (dateOnly ? '<div class="small">Only the ship date changed. Every net of this order gets a new label with the new date.</div>' + '<div class="chips fix-act"><button type="button" class="chip' + (a === 'change' ? ' on' : '') + '" data-fa="change">New date</button><button type="button" class="chip' + (a === 'mistake' ? ' on' : '') + '" data-fa="mistake">Sheet mistake</button></div>'
          : '<div class="small"><b>What is this?</b></div><div class="chips fix-act">' + [['change', 'Real change'], ['mistake', 'Sheet mistake'], ['repl', 'Replacement']].map(function (x) { return '<button type="button" class="chip' + (a === x[0] ? ' on' : '') + '" data-fa="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>') +
        (a ? '<div class="small fix-say">' + (a === 'change' ? 'The app writes <b>Change</b> in the order sheet and prints the new <b>CH</b> labels. The old labels stop working.' : a === 'mistake' ? 'The nets go on as they were sent. The order sheet\'s App status asks the order team to fix this row.' : 'The nets go on as they were sent. A replacement is made as its own order.') + '</div>' : '') +
        (needCut ? '<div class="small"><b>' + cut.map(function (x) { return 'Net ' + x.no; }).join(', ') + ' already started (' + esc(stepOf(cut[0])) + '). Recut ' + (cut.length > 1 ? 'them' : 'it') + ' to the new size?</b></div><div class="chips fix-cut"><button type="button" class="chip' + (st.recut === 'yes' ? ' on' : '') + '" data-fc="yes">Yes, recut</button><button type="button" class="chip' + (st.recut === 'no' ? ' on' : '') + '" data-fc="no">No, make it again</button></div>' +
          (st.recut === 'no' ? '<div class="small muted">Back to Cutting. The old net is kept as a left-over and offered to orders that fit.</div>' : '') : '') +
        (a === 'change' && redo.length ? '<div class="small">' + redo.map(function (x) { return 'Net ' + x.no; }).join(', ') + ': colour or type changed, so ' + (redo.length > 1 ? 'they go' : 'it goes') + ' back to Cutting. The old net is kept as a left-over.</div>' : '') +
        (a ? '<div class="small"><b>Why?</b></div><div class="chips fix-why">' + ['Customer asked', 'Sheet error', 'Amazon replacement', 'Other'].map(function (r) { return '<button type="button" class="chip' + (st.why === r ? ' on' : '') + '" data-fw="' + esc(r) + '">' + esc(r) + '</button>'; }).join('') + '</div>' +
          '<input id="fxNote" maxlength="200" placeholder="' + (st.why === 'Other' ? 'What happened?' : 'Note (optional)') + '" value="' + esc(st.note || '') + '">' : '') +
        (msg ? '<div class="small"><b>' + esc(msg) + '</b></div>' : '') +
        '<div class="cfm-b fix-foot"><button type="button" class="btn primary" id="fxGo"' + (ok ? '' : ' disabled') + '>' + esc(go) + '</button><button type="button" class="btn" data-popx="1">Back</button></div></div>';
      el.querySelectorAll('[data-fa]').forEach(function (b) { b.onclick = function () { st.act = b.dataset.fa; st.why = whyFor[st.act]; paint(); }; });
      el.querySelectorAll('[data-fc]').forEach(function (b) { b.onclick = function () { st.recut = b.dataset.fc; paint(); }; });
      el.querySelectorAll('[data-fw]').forEach(function (b) { b.onclick = function () { st.why = b.dataset.fw; paint(); if (st.why === 'Other') el.querySelector('#fxNote').focus(); }; });
      var ni = el.querySelector('#fxNote'); if (ni) ni.oninput = function () { st.note = ni.value; var g = el.querySelector('#fxGo'); g.disabled = !(st.act && st.why && (st.why !== 'Other' || ni.value.trim()) && (!(st.act === 'change' && cut.length) || st.recut)); };
      el.querySelector('#fxGo').onclick = send;
    }
    function close() { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('pop-on'); }
    el.onclick = function (e) { if (e.target === el || e.target.closest('[data-popx]')) close(); };
    el.onkeydown = function (e) { if (e.key === 'Escape') close(); };
    function send() {
      if (cusView.busy) return;
      var note = (st.note || '').trim(), why = st.why === 'Other' ? 'Other' : st.why;
      cusView.busy = true; paint('Saving…');
      sheetCall({ action: 'cusfix', station: S.settings.station || '', tab: o.tab, row: o.row, id: o.id, act: st.act, recut: st.recut, reason: why, note: note }).then(function (r) {
        cusView.busy = false;
        if (!r.ok) { paint(r.auth ? 'Please sign in again.' : (r.error || 'Not done.')); return; }
        close();
        if (st.act !== 'change') { cusLoad(o.id + ': kept as sent in ' + c.cw + (st.act === 'mistake' ? '. The order sheet asks the order team to fix the row.' : '.')); return; }
        var x = woFromRemote({ orders: [r.order] }).orders[r.order.id]; woState().orders[x.id] = x; save();
        var nodes = []; woNetList(x).forEach(function (y) { if ((r.codes || []).indexOf(y.code) >= 0) nodes.push([x, y]); });
        cusView.msg = o.id + ': Change written in the order sheet. CH' + r.ch + ', ' + (r.codes || []).length + ' new label' + ((r.codes || []).length > 1 ? 's' : '') + '. Take the old labels off.' + ((r.back || []).length ? ' ' + r.back.length + ' net' + (r.back.length > 1 ? 's go' : ' goes') + ' back to Cutting; the old net is a left-over.' : '');
        if (nodes.length) woPrintPairs(nodes);
        cusLoad(cusView.msg);
      }).catch(function () { cusView.busy = false; paint('No internet: nothing was changed. Fix needs the internet, because it reads and writes the order sheet.'); });
    }
    paint(); el.hidden = false; document.body.classList.add('pop-on');
  }
  function cusLeftHtml(o, k) { // left-over nets that fit this order: tick to use one instead of making a new net
    if (o.problems.length || !(o.left || []).length || !chgOn()) return '';
    var m = cusView.lo[k] || {};
    return '<div class="small cus-left">' + o.left.map(function (l) { return '<label class="chk"><input type="checkbox" data-cus-lo="' + esc(k + '~' + l.lo) + '"' + (m[l.lo] ? ' checked' : '') + '> Use left-over <b>' + esc(l.lo) + '</b>: ' + esc(cusName(l.net)) + (l.exact ? ' (same size)' : ' (bigger: trim to ' + esc(cusName(l.need).replace(/^\S+ /, '')) + ')') + (l.place ? ' · at <b>' + esc(l.place) + '</b>' : '') + ' · made ' + esc(woWhen(l.made)) + (l.from ? ', from ' + esc(l.from) : '') + '</label>'; }).join('') + '</div>';
  }
  function cusChangeDo(o) {
    if (cusView.busy) return;
    cusView.busy = true; cusView.msg = 'Making new labels for ' + o.id + '…'; cusPaint();
    sheetCall({ action: 'cuschange', station: S.settings.station || '', tab: o.tab, row: o.row, id: o.id }).then(function (r) {
      cusView.busy = false;
      if (!r.ok) { cusView.msg = r.auth ? 'Please sign in again.' : (r.error || 'Not done.'); cusPaint(); return; }
      var x = woFromRemote({ orders: [r.order] }).orders[r.order.id]; woState().orders[x.id] = x; save();
      var nodes = []; woNetList(x).forEach(function (y) { if ((r.codes || []).indexOf(y.code) >= 0) nodes.push([x, y]); });
      cusView.done = (r.changed || []).map(function (c) { return { order: x.id, code: c.code, was: c.was, now: c.now, no: c.no, id: o.id }; }).filter(function (c) { var y = woNetList(x).filter(function (z) { return z.code === c.code; })[0]; return y && (y.step > 0 || y.st !== 'wait'); });
      cusView.msg = o.id + ': CH' + r.ch + ', ' + (r.codes || []).length + ' new label' + ((r.codes || []).length > 1 ? 's' : '') + '. The old labels no longer work: take them off.';
      if (nodes.length) woPrintPairs(nodes);
      cusLoad(cusView.msg);
    }).catch(function () { cusView.busy = false; cusView.msg = 'No internet: nothing was changed. New labels need the internet.'; cusPaint(); });
  }
  function cusOldNets(el) { // a changed net was already started: production decides; the label keeps it tracked
    var mgr = can('Manager');
    el.innerHTML = '<div class="card wo-fixc"><b>Already started: what did production do?</b>' + cusView.done.map(function (c, i) {
      return '<div class="cus-od"><div class="small">' + esc(c.id) + ' net ' + c.no + ': ' + esc(cusName(c.was)) + ' → <b>' + esc(cusName(c.now)) + '</b></div>' + (mgr ? '<div class="row"><button type="button" class="btn" data-od="' + i + '|trim">Trim it, keep going</button><button type="button" class="btn" data-od="' + i + '|keep">Start again, keep the old net</button><button type="button" class="btn" data-od="' + i + '|scrap">Start again, scrap the old net</button></div>' +
        '<label class="f" data-odp="' + i + '" hidden>Where is the old net kept? Scan or type a label<input data-odpi="' + i + '" maxlength="40" placeholder="e.g. AL-C1-R1"></label><button type="button" class="btn primary" data-odk="' + i + '" hidden>Save</button>' : '<div class="small muted">A manager decides: trim it, or start again.</div>') + '</div>';
    }).join('') + '<button type="button" class="btn" id="cusOdX">Close</button></div>';
    function finish(i) { cusView.done.splice(i, 1); if (!cusView.done.length) cusView.done = null; cusPaint(); }
    function again(c, why) {
      var o = woState().orders[c.order], x = o && woNetList(o).filter(function (z) { return z.code === c.code; })[0]; if (!x) return;
      x.step = 0; x.st = 'wait'; x.db = ['', '', '', '', '']; x.by = sess.emp; x.at = now(); x.note = why; woCount(o);
      addLog({ type: 'WOSET', who: sess.emp, codes: [c.code], step: 0, status: 'wait', reason: why, order: o.id, net: c.now, note: 'Changed ' + c.code + ': back to Cutting · reason: ' + why });
    }
    el.querySelectorAll('[data-od]').forEach(function (b) { b.onclick = function () {
      var a = b.dataset.od.split('|'), i = +a[0], c = cusView.done[i]; if (!c) return;
      if (a[1] === 'trim') { finish(i); return; }
      if (a[1] === 'keep') { el.querySelector('[data-odp="' + i + '"]').hidden = false; el.querySelector('[data-odk="' + i + '"]').hidden = false; el.querySelector('[data-odpi="' + i + '"]').focus(); return; }
      again(c, 'Customer changed the order (CH)');
      addLog({ type: 'WOLEFT', who: sess.emp, act: 'scrap', net: c.was, from: c.id, code: c.code, note: 'Left-over scrapped: ' + cusName(c.was) + ' (from ' + c.id + ')' }); save();
      toast('Back to Cutting. The old net is scrapped.'); finish(i);
    }; });
    el.querySelectorAll('[data-odk]').forEach(function (b) { b.onclick = function () {
      var i = +b.dataset.odk, c = cusView.done[i]; if (!c) return;
      var place = el.querySelector('[data-odpi="' + i + '"]').value.trim().toUpperCase();
      again(c, 'Customer changed the order (CH)');
      woState().left.push({ id: '', net: c.was, from: c.id, code: c.code, made: now(), place: place, note: '' });
      addLog({ type: 'WOLEFT', who: sess.emp, act: 'keep', net: c.was, from: c.id, code: c.code, place: place, note: 'Left-over kept: ' + cusName(c.was) + (place ? ' at ' + place : '') + ' (from ' + c.id + ')' }); save();
      toast('Back to Cutting. The old net is kept as a left-over.'); finish(i);
    }; });
    document.getElementById('cusOdX').onclick = function () { cusView.done = null; cusPaint(); };
  }
  function cusSend() {
    var d = cusView.data; if (!d || cusView.busy) return;
    var pick = (d.orders || []).filter(function (o) { return !o.problems.length && !o.change && cusView.tick[cusPickKey(o)]; }).map(function (o) { var lo = Object.keys(cusView.lo[cusPickKey(o)] || {}).filter(function (id) { return (o.left || []).some(function (l) { return l.lo === id; }); }); return lo.length ? { tab: o.tab, row: o.row, id: o.id, lo: lo } : { tab: o.tab, row: o.row, id: o.id }; });
    if (!pick.length) return;
    var key = JSON.stringify(pick); if (!S.cusReq || S.cusReq.key !== key) S.cusReq = { key: key, req: 'CQ-' + newId() }; // sent twice (answer lost): made once
    cusView.busy = true; cusView.msg = 'Sending ' + pick.length + ' order' + (pick.length > 1 ? 's' : '') + ' to production…'; cusPaint();
    sheetCall({ action: 'cussend', req: S.cusReq.req, station: S.settings.station || '', pick: pick }).then(function (r) {
      cusView.busy = false;
      if (!r.ok) { cusView.msg = r.auth ? 'Please sign in again.' : (r.error || 'Not sent.'); cusPaint(); return; }
      S.cusReq = null; cusView.lo = {};
      var made = (r.orders || []).map(function (o) { return cusTake(o); }); save();
      cusView.tick = {};
      cusView.msg = (made.length ? 'Sent as ' + made.map(function (o) { return o.id; }).join(', ') + ': ' + made.reduce(function (a, o) { return a + cusSubs(o).length; }, 0) + ' customer order(s), ' + made.reduce(function (a, o) { return a + o.qty; }, 0) + ' labels (' + made.map(cusMixText).join('; ') + ').' : '') + ((r.refused || []).length ? ' Not sent: ' + r.refused.map(function (x) { return x.id + ' (' + x.why + ')'; }).join('; ') : '');
      if (made.length) woPrintMany(made);
      cusLoad();
    }).catch(function () { cusView.busy = false; cusView.msg = 'No internet: nothing was sent. Sending needs the internet; scanning nets works without it.'; cusPaint(); });
  }
  function cusTake(o) { // a custom order the sheet made: kept on this phone with its nets, like any work order
    var lns = o.lines || [], x = { id: o.id, net: o.net, qty: o.qty, created: o.created, by: o.by, due: o.due || '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0, note: o.note || '', purpose: 'Custom', ref: o.ref || '', lines: lns, nets: {}, custom: o.custom || null, wait: false, owed: 0 };
    if (o.nets) { var y = woFromRemote({ orders: [o] }).orders[o.id]; x.nets = y.nets; woState().orders[o.id] = x; return x; } // version 18: the nets come with their barcodes
    var k = 0; lns.forEach(function (l) { for (var c = 0; c < l.qty; c++) { k++; x.nets[k] = { no: k, step: 0, st: 'wait', by: '', at: '', box: '', label: 1, rw: 0, db: ['', '', '', '', ''], note: '', net: l.net, dest: '', ref: '' }; } });
    woState().orders[o.id] = x; return x;
  }
  var woQT = 0;
  var woView = { filter: 'open', open: null, all: false, tick: {}, lines: [], tab: '', q: '', max: 30, type: 'Door' }, WO_FOLD = 12; // an opened order lists its nets only up to 12 until Show is tapped
  function woProgress(o) { // where the nets are: "12 at Stitch base · 8 on the rack · 4 ready for FBA"
    if (!o.nets) return o.racked + ' on the rack' + (o.ready ? ' · ' + o.ready + ' ready' : '') + (o.shipped ? ' · ' + o.shipped + ' shipped' : '') + (o.rejected ? ' · ' + o.rejected + ' rejected' : '');
    var c = {}; woNetList(o).forEach(function (x) { var k = x.st === 'racked' ? 'on the rack' : x.st === 'rejected' ? 'rejected' : x.st === 'ready' ? 'ready (not in stock)' : x.st === 'shipped' ? 'shipped' : x.st === 'closed' ? 'completed by hand' : x.step === WO_RACK && x.st === 'wait' ? 'packed' : (x.st === 'recv' ? 'at ' : 'waiting for ') + woStepName(x.net, x.step); c[k] = (c[k] || 0) + 1; });
    return Object.keys(c).map(function (k) { return c[k] + ' ' + k; }).join(' · ');
  }
  function woReadyOf(o) { // nets ready to go (packed and past it, not rejected) out of the nets still counted
    var l = woNetList(o), rej = l.filter(function (x) { return x.st === 'rejected'; }).length, go = l.filter(function (x) { return x.st === 'ready' || x.st === 'racked' || x.st === 'shipped' || x.st === 'closed'; }).length;
    return { go: go, of: l.length - rej };
  }
  function viewOrders() {
    var wt = winOn() && woView.type === 'Window' ? 'Window' : 'Door', sizes = woSizes(wt), mgr = can('Manager'), all = Object.keys(woState().orders).map(function (k) { return S.wo.orders[k]; }).sort(function (a, b) { return a.created < b.created ? 1 : -1; });
    var wq = woView.q.trim().toLowerCase();
    var list = all.filter(function (o) { var open = o.state !== 'done' || (o.ready || 0) > 0; return woView.filter === 'all' || (woView.filter === 'open' ? open : !open); })
      .filter(function (o) { return !wq || [o.id, woWhat(o), o.ref, o.note, o.purpose, o.custom ? JSON.stringify(o.custom.subs || o.custom) : ''].join(' ').toLowerCase().indexOf(wq) >= 0; });
    var listAll = list.length; list = list.slice(0, woView.max); // long lists fold (owner 19 Dec 2026): 30 at a time
    var people = S.workers.filter(function (w) { return w.active !== false; }), rights = (S.wo.rights && S.wo.rights.ids) || [], delOk = woDelOn(), closeOk = woCloseOn(), tickOk = delOk || closeOk, mix = woMixOn();
    var cusH = cusCardHtml() + loCardHtml(), nOpen = all.filter(function (o) { return o.state !== 'done' || (o.ready || 0) > 0; }).length;
    // laptops (owner 6 Dec 2026): the Orders list comes first; New work order and Custom size orders open from the buttons on top
    var tab = woView.tab || (all.length || !canOrders() ? 'list' : 'new'); if ((tab === 'cus' && !cusH) || (tab === 'new' && !canOrders())) tab = 'list'; // Fix rights only: no new orders // no orders yet: the New work order form
    function pane(k, html) { return '<div class="wo-pane" data-wo-pane="' + k + '"' + (tab === k ? '' : ' hidden') + '>' + html + '</div>'; }
    h('<h2>Work orders</h2>' + (sheetOn() && !woOn() ? '<div class="note">' + esc(OLD_SHEET) + 'work orders cannot be made yet.</div>' : '') +
      (sheetOn() && woOn() && !mix ? '<div class="note">' + esc(OLD_SHEET) + 'each size becomes its own order and the nets go to the rack.</div>' : '') +
      '<div class="row wo-tabs" id="woTabs">' + [['list', 'Orders' + (nOpen ? ' <span class="wo-tabn">' + nOpen + ' open</span>' : '')]].concat(canOrders() ? [['new', '+ New work order']] : []).concat(cusH ? [['cus', 'Custom size orders']] : []).map(function (t) { return '<button type="button" class="btn' + (tab === t[0] ? ' primary' : '') + '" data-wo-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      pane('list', woInStockHtml() + woLabelsCard() +
      '<div class="card" id="woDetail" hidden></div><div id="woDel"></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:center"><h3>Orders</h3><input id="woQ" type="search" class="wo-q" placeholder="Find order, size or ID" value="' + esc(woView.q) + '" autocomplete="off"><div class="row">' + [['open', 'Open'], ['done', 'Finished'], ['all', 'All']].map(function (f) { return '<button type="button" class="btn' + (woView.filter === f[0] ? ' primary' : '') + '" data-wo-f="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div></div>' +
      (closeOk ? '<div class="row wo-delbar"><button type="button" class="btn" id="woCloseSel">Mark ticked complete</button>' + tipBtn('WOCLOSEM') + '</div>' : '') +
      (delOk ? (newLook() ? '<details class="wo-delm"><summary>⋯ Delete orders</summary><div class="row wo-delbar"><button type="button" class="btn" id="woDelSel">Delete ticked</button><button type="button" class="btn" id="woDelAll">Clear all work orders</button>' + tipBtn('WODELS') + '</div></details>'
        : '<div class="row wo-delbar"><button type="button" class="btn" id="woDelSel">Delete ticked</button><button type="button" class="btn" id="woDelAll">Clear all work orders</button>' + tipBtn('WODELS') + '</div>') : '') +
      '<div class="tablewrap wo-tw"><table class="wo-tbl"><thead><tr>' + (tickOk ? '<th><input type="checkbox" id="woTickAll" aria-label="Tick all"></th>' : '') + '<th>Order</th><th></th><th>Nets</th><th>Goes to</th><th>Ready</th><th>Where the nets are</th><th>Due</th><th>Made</th></tr></thead><tbody>' +
      (list.map(function (o) { var ls = o.lines || [], n = ls.length === 1 ? BY_ID[ls[0].net] : null, rd = o.nets ? woReadyOf(o) : null;
        return '<tr>' + (tickOk ? '<td class="wo-c-tick"><input type="checkbox" data-wo-tick="' + esc(o.id) + '"' + (woView.tick[o.id] ? ' checked' : '') + ' aria-label="Tick ' + esc(o.id) + '"></td>' : '') + '<td class="wo-c-id"><button type="button" class="linkbtn wo-idl" data-wo-open="' + esc(o.id) + '"><code>' + esc(o.id) + '</code></button>' + (o.purpose === 'Custom' && o.custom ? woCusIds(o) : '') + (o.wait ? ' <span class="pill p-warn">labels not printed</span>' : '') + '</td><td class="wo-c-act"><button class="btn" data-wo-open="' + esc(o.id) + '">Open</button>' + (o.nets ? '<button class="btn' + (o.wait ? ' primary' : '') + '" data-wo-print="' + esc(o.id) + '">' + (o.wait ? 'Print ' + o.qty + ' labels' : 'Print labels') + '</button>' : '') + '</td><td class="wo-c-nets">' + (n ? '<span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) : esc(woWhat(o))) + ' · <b>' + o.qty + '</b></td>' +
          '<td class="small wrap" data-l="Goes to">' + esc(woPurShort(o)) + (woOwedLeft(o) ? ' · <b>' + woOwedLeft(o) + ' owed</b>' : '') + (o.note ? '<div class="muted">' + esc(o.note) + '</div>' : '') + '</td><td data-l="Ready">' + (rd ? rd.go + '/' + rd.of + (rd.of && rd.go === rd.of ? ' <span class="pill p-ok">All ready</span>' : '') : '') + '</td><td class="small wrap wo-c-where" data-l="Where">' + esc(woProgress(o)) + '</td><td data-l="Due">' + esc(woDueText(o)) + (woLate(o) ? ' <span class="pill p-bad">Late</span>' : '') + (o.state === 'done' && o.due && o.finished > o.due ? ' <span class="pill p-warn">Was late</span>' : '') + '</td><td class="muted small" data-l="Made">' + esc(woWhen(o.created)) + ' · ' + esc(o.by || '') + '</td></tr>'; }).join('') ||
        '<tr><td colspan="' + (tickOk ? 9 : 8) + '" class="muted">No ' + (woView.filter === 'open' ? 'open ' : woView.filter === 'done' ? 'finished ' : '') + 'work orders.</td></tr>') + '</tbody></table></div>' + (listAll > list.length ? '<div class="row wo-more"><button type="button" class="btn" id="woMore">Show ' + Math.min(30, listAll - list.length) + ' more</button><span class="small muted">' + list.length + ' of ' + listAll + ' shown</span></div>' : '') + '</div>' +
      (mgr ? '<details class="card wo-rights"><summary><b>Label printing</b> ' + tipBtn('WORIGHTS') + ' <span class="small muted">' + (rights.length ? rights.map(function (id) { return esc(wname(id)); }).join(', ') : 'only managers') + '</span></summary><div class="small muted">Let someone make work orders and print all labels, for as long as you choose. Take it back any time.</div>' +
        '<div class="row" style="align-items:flex-end"><label class="f">Person<select id="woRP">' + people.map(function (w) { return '<option value="' + esc(w.id) + '">' + esc(w.name) + ' (' + esc(w.id) + ')' + (rights.indexOf(w.id) >= 0 ? ' · has it' : '') + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="row wo-rdays">' + RIGHT_DAYS.map(function (d) { return '<button class="btn" type="button" data-wo-rgive="' + d[0] + '">' + d[1] + '</button>'; }).join('') + '</div>' +
        '<div class="small">' + (rights.length ? rights.map(function (id) { return '<b>' + esc(wname(id)) + '</b> ' + esc(rightUntilText(id)) + ' <button type="button" class="linkbtn" data-wo-rtake="' + esc(id) + '">take back</button>'; }).join(' · ') : 'Nobody else has it.') + '</div></details>' : '') +
      (mgr && cusOn() && fixOn() && sheetOn() ? (function () { var fx = (S.wo.rights && S.wo.rights.fixIds) || [];
        return '<details class="card wo-rights"><summary><b>Fix custom order changes</b> ' + tipBtn('CUSFIX') + ' <span class="small muted">' + (fx.length ? fx.map(function (id) { return esc(wname(id)); }).join(', ') : 'only managers') + '</span></summary><div class="small muted">Let someone use <b>Fix</b> on Custom size orders. It stays until you take it away.</div>' +
        '<div class="row" style="align-items:flex-end"><label class="f">Person<select id="woFP">' + people.filter(function (w) { return fx.indexOf(w.id) < 0 && w.level !== 'Manager' && w.level !== 'Admin' && w.level !== 'Owner'; }).map(function (w) { return '<option value="' + esc(w.id) + '">' + esc(w.name) + ' (' + esc(w.id) + ')</option>'; }).join('') + '</select></label><button class="btn" id="woFGive" type="button">Give</button></div>' +
        '<div class="small">' + (fx.length ? fx.map(function (id) { return '<b>' + esc(wname(id)) + '</b> <button type="button" class="linkbtn" data-wo-ftake="' + esc(id) + '">take away</button>'; }).join(' · ') : 'Nobody else.') + '</div></details>'; })() : '') +
'') +
      pane('new', '<div class="card"><h3>New work order</h3><form id="woNew" class="wo-form">' +
      (winOn() ? '<div class="row wo-type" style="align-items:center">' + [['Door', 'Door nets'], ['Window', 'Window and exhaust nets']].map(function (t) { return '<button type="button" class="btn' + (wt === t[0] ? ' primary' : '') + '" data-wo-type="' + t[0] + '">' + t[1] + '</button>'; }).join('') + tipBtn('WOMQW') + '</div>' : '') + // one order holds one type: they go through different steps
      '<div class="small muted">' + (wt === 'Window' ? 'Window and exhaust nets: Cutting, Stitching, Packing. Sizes as the Amazon SKU writes them (90x120, 3x2.5 ft); either order works. ' : '') + 'One order can hold many sizes and colours, for example all the nets for one FBA shipment. Add each size, or paste a list.</div>' +
      '<div class="row wo-addrow" style="align-items:flex-end"><label class="f">Size<input id="woSize" list="woSizes" placeholder="e.g. ' + (wt === 'Window' ? '90x120' : '210x150') + '" autocomplete="off"></label><datalist id="woSizes">' + sizes.map(function (s) { return '<option value="' + esc(szText(s)) + '">'; }).join('') + '</datalist>' +
      '<label class="f">Colour<select id="woCol">' + (wt === 'Window' ? WIN_COLORS.concat(['Yellow']) : DOOR_COLORS).map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Nets<input id="woQty" type="number" min="1" max="' + WO_MAX + '" inputmode="numeric"></label>' +
      '<button class="btn" id="woAdd" type="button">Add</button></div>' +
      '<details class="wo-paste"><summary>Paste a list</summary><div class="small muted">One size per line (or comma): size, colour, number of nets. Example: <b>' + (wt === 'Window' ? '90x120 Black 25, MQ-120x90-GR 16, 3x4 ft White 40' : '210x150 Black 25, 210x105 Grey 16') + '</b>.</div>' +
      '<textarea id="woPaste" rows="4" placeholder="' + (wt === 'Window' ? '90x120 Black 25&#10;3x4 ft White 40' : '210x150 Black 25&#10;210x105 Grey 16') + '"></textarea><button class="btn" id="woCheck" type="button">Add the list</button><div id="woPrev"></div></details>' +
      '<div id="woLinesBox"></div>' +
      (mix ? '<label class="f wide"><span>Where do the nets go after Packing? ' + tipBtn('WOPURP') + '</span><select id="woPur">' + WO_PURP.map(function (p) { return '<option value="' + p[0] + '">' + esc(p[1]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="f" id="woRefL" hidden><span id="woRefT">FBA shipment ID</span><input id="woRef" maxlength="60" autocomplete="off" placeholder="optional"></label>' +
        '<label class="f wide">Comment for the whole order<input id="woNote" maxlength="200" placeholder="optional, e.g. backup stock"></label>' : '') +
      '<label class="f">Due<input id="woDue" type="datetime-local" value="' + woDueDefault() + '"></label>' +
      '<button class="btn primary" id="woMakeB">Make order and print labels</button></form><div class="small" id="woMsg"></div></div>') +
      pane('cus', cusH));
    var msg = document.getElementById('woMsg');
    cusPaint(); var cl = document.getElementById('cusLoad'); if (cl) cl.onclick = cusLoad; loWire();
    function printed(os) { os.forEach(function (o) { woView.open = o.id; }); woView.lines = []; woView.tab = 'list'; viewOrders(); toast('Made ' + os.map(function (o) { return o.id; }).join(', ') + ': ' + os.reduce(function (a, o) { return a + o.qty; }, 0) + ' labels.'); woPrintMany(os); }
    function addLine(net, q) { var hit = woView.lines.filter(function (l) { return l.net.id === net.id; })[0]; if (hit) hit.qty += q; else woView.lines.push({ net: net, qty: q }); }
    function total() { return woView.lines.reduce(function (a, l) { return a + l.qty; }, 0); }
    function paintLines() {
      var box = document.getElementById('woLinesBox'), t = total(), mk = document.getElementById('woMakeB');
      box.innerHTML = woView.lines.length ? '<div class="tablewrap"><table class="wo-lines"><thead><tr><th>Net</th><th>Nets</th><th></th></tr></thead><tbody>' + woView.lines.map(function (l, i) { return '<tr><td><span class="sw sw-' + l.net.color + '"></span>' + esc(netLabel(l.net)) + '</td><td><b>' + l.qty + '</b></td><td><button type="button" class="linkbtn" data-wo-rm="' + i + '">Remove</button></td></tr>'; }).join('') +
        '<tr><td><b>' + woView.lines.length + ' size' + (woView.lines.length > 1 ? 's' : '') + '</b></td><td><b>' + t + '</b></td><td></td></tr></tbody></table></div>' + (t > WO_MAX ? '<div class="small"><b>One order has up to ' + WO_MAX + ' nets.</b> Remove some, or make two orders.</div>' : '') : '';
      mk.textContent = woView.lines.length ? (mix || woView.lines.length === 1 ? 'Make 1 order and print ' + t + ' labels' : 'Make ' + woView.lines.length + ' orders and print ' + t + ' labels') : 'Make order and print labels';
      box.querySelectorAll('[data-wo-rm]').forEach(function (b) { b.onclick = function () { woView.lines.splice(+b.dataset.woRm, 1); paintLines(); }; });
    }
    function fromFields(must) { // the size, colour and nets typed in: added as a line
      var sz = document.getElementById('woSize').value.trim(), qv = document.getElementById('woQty').value;
      if (!sz && !qv && !must) return true;
      var n = woNetOf(sz, document.getElementById('woCol').value, wt), q = parseInt(qv, 10);
      if (!n) { msg.textContent = wt === 'Window' ? 'No window net in that size and colour. Type the size, either order (e.g. 90x120 or 3x4 ft).' : 'No door net in that size. Pick a size from the list (e.g. 210x150).'; return false; }
      if (!(q >= 1 && q <= WO_MAX)) { msg.textContent = 'Type how many nets (1 to ' + WO_MAX + ').'; return false; }
      addLine(n, q); document.getElementById('woSize').value = ''; document.getElementById('woQty').value = ''; msg.textContent = ''; paintLines(); return true;
    }
    paintLines();
    var pur = document.getElementById('woPur');
    if (pur) pur.onchange = function () { var v = pur.value; document.getElementById('woRefL').hidden = !(v === 'FBA' || v === 'Bulk'); document.getElementById('woRefT').textContent = v === 'Bulk' ? 'Buyer name' : 'FBA shipment ID'; };
    document.getElementById('woAdd').onclick = function () { fromFields(true); document.getElementById('woSize').focus(); };
    document.getElementById('woNew').onsubmit = function (e) {
      e.preventDefault();
      if (!fromFields(!woView.lines.length)) return;
      if (!woView.lines.length) { msg.textContent = 'Add at least one size.'; return; }
      if (mix && total() > WO_MAX) { msg.textContent = 'One order has up to ' + WO_MAX + ' nets: remove some, or make two orders.'; return; }
      var due = document.getElementById('woDue').value, p = pur ? pur.value : 'Rack', ref = pur && (p === 'FBA' || p === 'Bulk') ? document.getElementById('woRef').value.trim() : '';
      woMake(woView.lines.slice(), { due: due ? new Date(due).toISOString() : '', purpose: p, ref: ref, note: pur ? document.getElementById('woNote').value.trim() : '' }, msg, printed);
    };
    document.getElementById('woCheck').onclick = function () {
      var ls = woLines(document.getElementById('woPaste').value, wt), bad = ls.filter(function (l) { return !l.net || !(l.qty >= 1 && l.qty <= WO_MAX); }), ok = ls.filter(function (l) { return bad.indexOf(l) < 0; }), pv = document.getElementById('woPrev');
      if (!ls.length) { pv.innerHTML = '<div class="small">Paste or type at least one line.</div>'; return; }
      ok.forEach(function (l) { addLine(l.net, l.qty); });
      pv.innerHTML = '<div class="small">' + (ok.length ? '<b>' + ok.length + ' line' + (ok.length > 1 ? 's' : '') + ' added</b> to the order below.' : '') + '</div>' +
        (bad.length ? '<div class="small"><b>' + bad.length + ' line' + (bad.length > 1 ? 's' : '') + ' cannot be read</b> and ' + (bad.length > 1 ? 'were' : 'was') + ' left out: ' + bad.map(function (l) { return '<b>' + esc(l.line) + '</b>'; }).join(', ') + '. Fix ' + (bad.length > 1 ? 'them' : 'it') + ' and add again.</div>' : '');
      document.getElementById('woPaste').value = bad.map(function (l) { return l.line; }).join('\n');
      paintLines();
    };
    var ig = document.getElementById('woInGo'); if (ig) ig.onclick = function () { var n = BY_ID[woView.instock.id]; woView.instock = null; afterRoute = { k: 'scan', f: function () { handle('CMD-PUTAWAY'); paChoose(n, n.pick === FLOOR2 ? FLOOR2 : n.pick); } }; location.hash = '#scan'; };
    var ino = document.getElementById('woInNo'); if (ino) ino.onclick = function () { woView.instock = null; viewOrders(); };
    app.querySelectorAll('[data-wo-type]').forEach(function (b) { b.onclick = function () { // doors and windows never share an order
      if (b.dataset.woType === wt) return;
      if (woView.lines.length) toast('The ' + woView.lines.length + ' line' + (woView.lines.length > 1 ? 's' : '') + ' added were cleared: door and window nets go in separate orders.');
      woView.type = b.dataset.woType; woView.lines = []; woView.tab = 'new'; viewOrders();
    }; });
    app.querySelectorAll('[data-wo-rgive]').forEach(function (b) { b.onclick = function () { var id = document.getElementById('woRP').value; if (!id) return; woRight(id, true, Number(b.dataset.woRgive)); }; });
    app.querySelectorAll('[data-wo-rtake]').forEach(function (b) { b.onclick = function () { woRight(b.dataset.woRtake, false); }; });
    var fgive = document.getElementById('woFGive'); if (fgive) fgive.onclick = function () { var id = document.getElementById('woFP').value; if (!id) return; woFixRight(id, true); };
    app.querySelectorAll('[data-wo-ftake]').forEach(function (b) { b.onclick = function () { woFixRight(b.dataset.woFtake, false); }; });
    app.querySelectorAll('[data-wo-f]').forEach(function (b) { b.onclick = function () { woView.filter = b.dataset.woF; woView.max = 30; viewOrders(); }; });
    var wqi = document.getElementById('woQ'); if (wqi) { wqi.oninput = function () { woView.q = wqi.value; woView.max = 30; clearTimeout(woQT); woQT = setTimeout(function () { viewOrders(); var x = document.getElementById('woQ'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 250); }; }
    var wmo = document.getElementById('woMore'); if (wmo) wmo.onclick = function () { woView.max += 30; viewOrders(); };
    app.querySelectorAll('[data-wo-lbldel]').forEach(function (b) { b.onclick = function () { if (S.wo.orders[b.dataset.woLbldel]) woDelForm([b.dataset.woLbldel], false); }; }); // sent to production by mistake
    app.querySelectorAll('[data-wo-lbl]').forEach(function (b) { b.onclick = function () { var o = S.wo.orders[b.dataset.woLbl]; if (!o) return; woPrint(o, woNetList(o), function () { woMarkPrinted(o); woView.open = o.id; viewOrders(); }); }; });
    app.querySelectorAll('[data-wo-open]').forEach(function (b) { b.onclick = function () { woView.open = b.dataset.woOpen; woView.all = false; woDetail(true); }; });
    app.querySelectorAll('[data-wo-tick]').forEach(function (b) { b.onchange = function () { if (b.checked) woView.tick[b.dataset.woTick] = 1; else delete woView.tick[b.dataset.woTick]; }; });
    var ta = document.getElementById('woTickAll'); if (ta) ta.onchange = function () { app.querySelectorAll('[data-wo-tick]').forEach(function (b) { b.checked = ta.checked; if (ta.checked) woView.tick[b.dataset.woTick] = 1; else delete woView.tick[b.dataset.woTick]; }); };
    var ds = document.getElementById('woDelSel'); if (ds) ds.onclick = function () { var ids = Object.keys(woView.tick).filter(function (id) { return S.wo.orders[id]; }); if (!ids.length) { toast('Tick the orders to delete first.'); return; } woDelForm(ids, false); };
    var cs = document.getElementById('woCloseSel'); if (cs) cs.onclick = function () { var ids = Object.keys(woView.tick).filter(function (id) { return S.wo.orders[id]; }); if (!ids.length) { toast('Tick the orders to mark complete first.'); return; } woCloseMany(ids); };
    var da = document.getElementById('woDelAll'); if (da) da.onclick = function () { var ids = Object.keys(S.wo.orders); if (!ids.length) { toast('There are no work orders.'); return; } woDelForm(ids, true); };
    app.querySelectorAll('[data-wo-tab]').forEach(function (b) { b.onclick = function () { // switch without drawing again: nothing typed is lost
      woView.tab = b.dataset.woTab;
      app.querySelectorAll('[data-wo-tab]').forEach(function (x) { x.classList.toggle('primary', x === b); });
      app.querySelectorAll('[data-wo-pane]').forEach(function (p) { p.hidden = p.dataset.woPane !== woView.tab; });
      if (woView.tab === 'cus' && !cusView.data && !cusView.busy && document.getElementById('cusLoad')) cusLoad(); // read the order sheet straight away
      if (woView.tab === 'new') { var f = document.getElementById('woSize'); if (f) f.focus(); }
    }; });
    app.querySelectorAll('[data-wo-print]').forEach(function (b) { b.onclick = function () { var o = S.wo.orders[b.dataset.woPrint]; if (o) woPrintOrder(o); }; });
    if (woView.open) woDetail(false);
  }
  function woPrintOrder(o) { // every label of the order that is still in production (all of them when none is)
    var list = woNetList(o); if (!list.length) { toast('The nets of this order are no longer on this device.'); return; }
    var left = list.filter(function (x) { return x.st !== 'racked' && x.st !== 'shipped' && x.st !== 'closed'; });
    woPrintPairs((left.length ? left : list).map(function (x) { return [o, x]; }), function () { if (o.wait) { woMarkPrinted(o); viewOrders(); } });
  }
  // ---- delete work orders (owner 23 Nov 2026, Code.gs version 13): managers and the owner. First see what is in them. ----
  function woDelOn() { return can('Manager') && (!sheetOn() || (S.sheetV || 0) >= WODEL_V); }
  function woDelSum(ids) { // what is in these orders: nets per step, nets on the rack (and in which box)
    var c = {}, nets = 0, racked = {}, nr = 0, made = 0, unknown = 0;
    ids.forEach(function (id) {
      var o = S.wo.orders[id]; if (!o) return;
      if (!o.nets) { nets += o.qty; nr += o.racked || 0; unknown += o.racked || 0; c['on the rack'] = (c['on the rack'] || 0) + (o.racked || 0); c.rejected = (c.rejected || 0) + (o.rejected || 0); made += (o.racked || 0) + (o.rejected || 0); return; }
      woNetList(o).forEach(function (x) {
        nets++;
        var k = x.st === 'racked' ? 'on the rack' : x.st === 'rejected' ? 'rejected' : x.st === 'ready' ? 'ready (packed, not in stock)' : x.st === 'shipped' ? 'shipped' : x.st === 'closed' ? 'completed by hand' : x.step === 0 && x.st === 'wait' ? 'not started' : (x.st === 'recv' ? 'at ' : 'waiting for ') + WO_STEPS[x.step];
        c[k] = (c[k] || 0) + 1;
        if (x.st === 'racked') { nr++; var b = woNetId(o, x) + '|' + (x.box || FLOOR2); racked[b] = (racked[b] || 0) + 1; }
        if (x.step > 0 || x.st !== 'wait') made++;
      });
    });
    return { counts: c, nets: nets, racked: racked, nRacked: nr, started: made, unknown: unknown };
  }
  function woDelForm(ids, all) {
    var el = document.getElementById('woDel'); if (!el) return;
    var m = woDelSum(ids), order = ['not started'].concat(WO_STEPS.map(function (s) { return 'waiting for ' + s; }).reduce(function (a, k, i) { return a.concat([k, 'at ' + WO_STEPS[i]]); }, []), ['ready (packed, not in stock)', 'on the rack', 'shipped', 'completed by hand', 'rejected']);
    var lines = order.filter(function (k) { return m.counts[k]; }).map(function (k) { return '<li><b>' + m.counts[k] + '</b> ' + esc(k) + '</li>'; }).join('');
    var rk = Object.keys(m.racked).map(function (k) { var p = k.split('|'), n = BY_ID[p[0]]; return esc(n ? netLabel(n) : p[0]) + ': ' + m.racked[k] + ' in ' + esc(p[1] === FLOOR2 ? 'TOP (top of the racks)' : p[1]); }).join('<br>');
    el.innerHTML = '<div class="card wo-delc"><h3>' + (all ? 'Clear all work orders' : 'Delete ' + ids.length + ' work order' + (ids.length > 1 ? 's' : '')) + '</h3>' +
      '<div class="small">' + (ids.length > 8 ? esc(ids.slice().sort().slice(0, 3).join(', ')) + ' … ' + esc(ids.slice().sort().slice(-1)[0]) : esc(ids.slice().sort().join(', '))) + ' · <b>' + m.nets + ' nets</b></div>' +
      '<div class="small">Where the nets are now:</div><ul class="small wo-dellist">' + lines + '</ul>' +
      (m.started ? '<div class="note"><b>' + m.started + (m.started > 1 ? ' nets were' : ' net was') + ' already worked on.</b> Deleting removes them from the app: their labels stop working.</div>' : '<div class="small muted">No net has been worked on yet.</div>') +
      (m.nRacked ? '<label class="chk"><input type="checkbox" id="woDelStock" checked> Take the <b>' + m.nRacked + ' racked net' + (m.nRacked > 1 ? 's' : '') + '</b> off stock and off the box again' + (rk ? '<br><span class="small">' + rk + '</span>' : '') + '</label>' : '') +
      '<label class="chk"><input type="checkbox" id="woDelHist" checked> Also remove the step history and the people\'s numbers for ' + (ids.length > 1 ? 'these orders' : 'this order') + '</label>' +
      (all ? '<label class="chk"><input type="checkbox" id="woDelNo" checked> Start order numbers again at WOMQD001 (throw away all old labels first)</label>' : '') +
      '<label class="f">Why<select id="woDelWhy"><option value="">Pick a reason</option><option>Test orders</option><option>Made by mistake</option><option>Wrong size, colour or number</option><option>Order cancelled</option><option>Other</option></select></label>' +
      '<label class="f" id="woDelOtherL" hidden>Say why<input id="woDelOther" maxlength="100"></label>' +
      (all ? '<label class="f">Type DELETE to confirm<input id="woDelType" autocomplete="off" autocapitalize="characters"></label>' : '') +
      '<div class="row"><button type="button" class="btn danger" id="woDelGo">Yes, delete</button><button type="button" class="btn" id="woDelNoGo">Back</button></div><div class="small" id="woDelMsg"></div></div>';
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var why = document.getElementById('woDelWhy'), other = document.getElementById('woDelOtherL');
    why.onchange = function () { other.hidden = why.value !== 'Other'; };
    document.getElementById('woDelNoGo').onclick = function () { el.innerHTML = ''; };
    document.getElementById('woDelGo').onclick = function () {
      var msg = document.getElementById('woDelMsg'), r = why.value === 'Other' ? 'Other: ' + document.getElementById('woDelOther').value.trim() : why.value;
      if (!why.value || r === 'Other: ') { msg.textContent = 'Pick why first.'; return; }
      if (all && document.getElementById('woDelType').value.trim().toUpperCase() !== 'DELETE') { msg.textContent = 'Type DELETE to confirm.'; return; }
      var so = document.getElementById('woDelStock'), stockOff = !!(so && so.checked), hist = document.getElementById('woDelHist').checked, rs = document.getElementById('woDelNo');
      woDelete(ids, all, r, stockOff, hist, !!(rs && rs.checked), m);
      el.innerHTML = '';
    };
  }
  function woDelete(ids, all, reason, stockOff, hist, restart, m) {
    if (stockOff) Object.keys(m.racked).forEach(function (k) { var p = k.split('|'), q = Math.min(m.racked[k], onHand(p[0])); S.stock[p[0]] = onHand(p[0]) - q; shelfAdd(p[1], p[0], -m.racked[k], true); });
    ids.forEach(function (id) { delete S.wo.orders[id]; delete woView.tick[id]; });
    if (ids.indexOf(woView.open) >= 0) woView.open = null;
    var ev = { type: 'WODELETE', who: sess.emp, reason: reason, stockOff: stockOff, history: hist, note: 'Deleted ' + ids.length + ' work order(s), ' + m.nets + ' nets' + (m.nRacked ? (stockOff ? ', ' + m.nRacked + ' racked taken off stock' : ', racked kept in stock') : '') + ' · reason: ' + reason };
    if (all) { ev.all = true; ev.restart = restart; } else ev.orders = ids;
    addLog(ev); save();
    toast(ids.length + ' work order' + (ids.length > 1 ? 's' : '') + ' deleted.');
    viewOrders();
  }
  function woPrintMany(os) { var pairs = []; os.forEach(function (o) { woNetList(o).forEach(function (x) { pairs.push([o, x]); }); }); woPrintPairs(pairs); }
  function woFixRight(id, on) { // version 25: Fix rights stay until a manager takes them away
    var r = woState().rights; r.fixIds = (r.fixIds || []).filter(function (x) { return x !== id; }); if (on) r.fixIds.push(id);
    addLog({ type: 'WOFIXRIGHT', who: sess.emp, badge: id, on: on, note: (on ? 'Fix custom order changes given to ' : 'Fix custom order changes taken from ') + wname(id) }); save();
    toast(on ? wname(id) + ' can fix custom order changes.' : wname(id) + ' can no longer fix custom order changes.'); viewOrders();
  }
  // label printing (owner 19 Dec 2026, Code.gs v28): a manager gives it for today, 7 days, 1 month or 6 months and takes it back any time
  var RIGHT_DAYS = [[1, 'Today'], [7, '7 days'], [30, '1 month'], [182, '6 months']];
  function rightLastDay(days) { var d = new Date(); d.setDate(d.getDate() + days - 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function rightUntilText(id) {
    var u = (woState().rights.untilIds || {})[id]; if (!u) return ''; var d = new Date(u + 'T12:00:00');
    return u === rightLastDay(1) ? '(today)' : '(until ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ')';
  }
  function woRight(id, on, days) {
    var r = woState().rights; days = on ? (days || 1) : 0;
    r.ids = (r.ids || []).filter(function (x) { return x !== id; }); if (on) r.ids.push(id);
    r.untilIds = r.untilIds || {}; if (on) r.untilIds[id] = rightLastDay(days); else delete r.untilIds[id];
    var how = on ? rightUntilText(id) : '';
    addLog({ type: 'WORIGHT', who: sess.emp, badge: id, on: on, days: days || undefined, note: (on ? 'Label printing given to ' + wname(id) + ' ' + how : 'Label printing taken from ' + wname(id)) }); save();
    toast(on ? wname(id) + ' can make orders and print labels ' + how.replace(/[()]/g, '') + '.' : wname(id) + ' can no longer print labels.'); viewOrders();
  }
  function woDetail(scroll) {
    var el = document.getElementById('woDetail'), o = woState().orders[woView.open]; if (!el) return;
    if (!o) { el.hidden = true; return; }
    var mgr = can('Manager'), list = woNetList(o), people = S.workers.filter(function (w) { return w.active !== false; }), ls = o.lines || [], multi = ls.length > 1, apart = woApart(o.purpose);
    var wait = [0, 0, 0, 0, 0, 0], recv = [0, 0, 0, 0, 0], passed = [0, 0, 0, 0, 0, 0], ready = list.filter(function (x) { return x.st === 'ready'; });
    list.forEach(function (x) { if (x.st === 'wait' && x.step <= WO_RACK) wait[x.step]++; if (x.st === 'recv') recv[x.step]++; for (var k = 0; k < Math.min(x.step, 6); k++) passed[k]++; });
    var shown = woView.all || list.length <= WO_FOLD ? list : [], old = Date.now() - 864e5, rd = woReadyOf(o);
    // readiness per size: how many of each are still in production, packed, ready, on the rack, shipped
    var per = {}; ls.forEach(function (l) { per[l.net] = { q: 0, work: 0, packed: 0, ready: 0, rack: 0, ship: 0, rej: 0, hand: 0 }; });
    list.forEach(function (x) { var p = per[woNetId(o, x)] = per[woNetId(o, x)] || { q: 0, work: 0, packed: 0, ready: 0, rack: 0, ship: 0, rej: 0, hand: 0 }; p.q++;
      if (x.st === 'rejected') p.rej++; else if (x.st === 'closed') p.hand++; else if (x.st === 'ready') p.ready++; else if (x.st === 'racked') p.rack++; else if (x.st === 'shipped') p.ship++; else if (x.step === WO_RACK) p.packed++; else p.work++; });
    var lastName = o.purpose === 'Custom' ? 'Ready to ship' : apart ? 'Ready for ' + woGoes(o.purpose, '') : 'Rack-in', winOnly = list.length > 0 && list.every(function (x) { return winStep(x.net); });
    el.innerHTML = '<div class="row wo-dhead" style="justify-content:space-between;align-items:center"><h3>' + esc(o.id) + ' · ' + esc(woWhat(o)) + ' · ' + o.qty + ' nets</h3><div class="row"><button class="btn' + (o.wait ? ' primary' : '') + '" id="woPrAll">' + (o.wait ? 'Print ' + o.qty + ' labels' : 'Print all labels') + '</button>' + (woCloseOn() && list.some(woLive) ? '<button class="btn" id="woDone1">Mark complete</button>' : '') + (woDelOn() ? '<button class="btn" id="woDel1">Delete order</button>' : '') + '<button class="btn" id="woClose">Close</button></div></div>' +
      '<div class="small">Goes to <b>' + esc(woGoes(o.purpose || 'Rack', o.ref)) + '</b>' + (apart ? ' (not in stock)' : '') + (o.note ? ' · ' + esc(o.note) : '') + (woOwedLeft(o) ? ' · <b>' + woOwedLeft(o) + ' owed, ship first</b>' : '') + '</div>' +
      (o.wait ? '<div class="small"><span class="pill p-warn">Labels not printed</span> More nets of this size sent from a pick list join this order until its labels are printed.</div>' : '') +
      '<div class="small">Made ' + esc(woWhen(o.created)) + ' by ' + esc(o.by || '') + ' · due <b>' + esc(woDueText(o)) + '</b>' + (woLate(o) ? ' <span class="pill p-bad">Late</span>' : '') + (o.state === 'done' ? ' · finished ' + esc(woWhen(o.finished)) : '') + ' · ' + o.racked + ' on the rack' + (o.ready ? ', ' + o.ready + ' ready (not in stock)' : '') + (o.shipped ? ', ' + o.shipped + ' shipped' : '') + (o.rejected ? ', ' + o.rejected + ' rejected' : '') + (o.closed ? ', ' + o.closed + ' completed by hand' : '') + '</div>' +
      (o.nets ? '<div class="wo-ready"><b>' + rd.go + ' of ' + rd.of + ' nets ready</b>' + (rd.of && rd.go === rd.of ? ' <span class="pill p-ok">All ready</span>' : '') + '</div>' +
        '<div class="tablewrap"><table class="wo-per"><thead><tr><th>Net</th><th>Nets</th><th>In work</th><th>Packed</th><th>' + (apart ? 'Ready' : 'On the rack') + '</th>' + (apart ? '<th>On the rack</th>' : '') + '<th>Shipped</th><th>Rejected</th></tr></thead><tbody>' +
        Object.keys(per).map(function (id) { var p = per[id], n = BY_ID[id], ok = p.q - p.rej > 0 && p.ready + p.rack + p.ship + p.hand === p.q - p.rej;
          return '<tr><td>' + (n ? '<span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) : esc(woNetText(id))) + (ok ? ' <span class="pill p-ok">ready</span>' : '') + (p.hand ? ' <span class="small">· ' + p.hand + ' completed by hand</span>' : '') + '</td><td>' + p.q + '</td><td>' + (p.work || '') + '</td><td>' + (p.packed || '') + '</td><td>' + ((apart ? p.ready : p.rack) || '') + '</td>' + (apart ? '<td>' + (p.rack || '') + '</td>' : '') + '<td>' + (p.ship || '') + '</td><td>' + (p.rej || '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      (mgr ? '<div class="row" style="align-items:flex-end"><label class="f">Due<input id="woDueE" type="datetime-local" value="' + woLocalInput(o.due) + '"></label><button class="btn" id="woDueS" type="button">Save due time</button>' +
        (woMixOn() && o.purpose !== 'Custom' ? '<button class="btn" id="woDestB" type="button">Change where it goes</button>' : '') + '</div><div id="woDestF"></div>' : '') +
      (o.nets && newLook() ? '<div class="nl-ladder">' + WO_STEPS.map(function (s, k) { if (winOnly && (k === 2 || k === 3)) return ''; if (winOnly && k === 1) s = 'Stitching'; var q = (wait[k] || 0) + (k < WO_RACK ? recv[k] || 0 : 0); return '<span class="' + (q ? 'on' : '') + '"><b>' + q + '</b>' + esc(k === WO_RACK ? lastName : s) + '</span>'; }).filter(Boolean).join('<i>→</i>') + '</div>' : '') +
      (o.nets ? '<div class="tablewrap"><table class="wo-steps"><thead><tr><th>Step</th><th>Waiting</th><th>Received</th><th>Passed</th>' + (mgr ? '<th>Whole order at once ' + tipBtn('WOBULK') + '</th>' : '') + '</tr></thead><tbody>' +
        WO_STEPS.map(function (s, k) {
          if (winOnly && (k === 2 || k === 3)) return ''; // custom windows: Cutting, Stitching, Packing
          if (winOnly && k === 1) s = 'Stitching';
          var b = mgr && k < WO_RACK ? (wait[k] ? '<button type="button" class="btn" data-wo-bulk="RECV" data-k="' + k + '">All ' + wait[k] + ' received</button> ' : '') + (recv[k] ? '<button type="button" class="btn" data-wo-bulk="DONE" data-k="' + k + '">All ' + recv[k] + ' done</button>' : '') :
            k === WO_RACK && mgr ? (apart && wait[k] ? '<button type="button" class="btn" data-wo-bulk="READY" data-k="' + k + '">All ' + wait[k] + ' ready for ' + esc(woGoes(o.purpose, o.ref)) + '</button>' : '<span class="small muted">each net with its box</span>') : '';
          return '<tr' + (!wait[k] && !(k < WO_RACK && recv[k]) && !passed[k] ? ' class="wo-st-0"' : '') + '><td>' + esc(k === WO_RACK ? lastName : s) + '</td><td>' + (wait[k] || '') + '</td><td>' + (k < WO_RACK ? recv[k] || '' : '') + '</td><td>' + (passed[k] || '') + '</td>' + (mgr ? '<td>' + b + '</td>' : '') + '</tr>';
        }).join('') +
        (ready.length ? '<tr><td>Ready (not in stock)</td><td>' + ready.length + '</td><td></td><td></td>' + (mgr ? '<td><button type="button" class="btn" data-wo-bulk="SHIP" data-k="6">All ' + ready.length + ' shipped</button> ' + (o.purpose === 'Custom' ? '' : '<button type="button" class="btn" id="woMoveTop" data-n="' + ready.length + '">Move all ' + ready.length + ' to the top of the racks</button>') + '</td>' : '') + '</tr>' : '') +
        '</tbody></table></div>' +
        (mgr ? '<div class="row" style="align-items:flex-end"><label class="f">Whole order done by<select id="woFor"><option value="">me (' + esc(wname(sess.emp)) + ')</option>' + people.map(function (w) { return '<option value="' + esc(w.id) + '">' + esc(w.name) + '</option>'; }).join('') + '</select></label><span class="small muted">The nets count for this person.</span></div>' : '') +
        (shown.length ? '<div class="tablewrap"><table class="wo-nets"><thead><tr><th>Net</th>' + (multi ? '<th>Size</th>' : '') + '<th>Where it is now</th><th>Cut</th><th>Base</th><th>Sides</th><th>Finish</th><th>Pack</th><th></th></tr></thead><tbody>' +
        shown.map(function (x) {
          var stuck = (x.st === 'wait' || x.st === 'recv') && x.at && new Date(x.at).getTime() < old, n = BY_ID[woNetId(o, x)], fin = x.st === 'racked' || x.st === 'shipped' || x.st === 'closed';
          return '<tr' + (x.st === 'rejected' ? ' class="bad-row"' : '') + '><td><code>' + esc(o.purpose === 'Custom' ? woShowCode(o, x) : woCode(o, x)) + '</code>' + (x.rw ? ' <span class="pill p-warn">rework ' + x.rw + '</span>' : '') + '</td>' + (multi ? '<td class="small">' + (n ? '<span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) : esc(woNetText(woNetId(o, x)))) + '</td>' : '') + '<td class="small">' + esc(woWhere(x, o)) + (stuck ? ' <span class="pill p-warn">over a day</span>' : '') + '</td>' +
            [0, 1, 2, 3, 4].map(function (k) { return '<td class="small">' + esc(x.db[k] ? wname(x.db[k]) : '') + '</td>'; }).join('') +
            '<td class="wo-act">' + (!fin && !o.wait ? '<button type="button" class="linkbtn" data-wo-rp="' + x.no + '">Reprint</button>' : '') + (mgr && x.st !== 'racked' ? ' <button type="button" class="linkbtn" data-wo-fix="' + x.no + '">Change</button>' : '') + (mgr && cwOn() && o.purpose === 'Custom' && o.custom ? ' <button type="button" class="linkbtn" data-wo-out="' + x.no + '">Take out</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '') + (list.length > shown.length ? '<button class="btn" id="woAll" type="button">Show the ' + list.length + ' nets (Reprint, Change)</button>' : '') +
        '<div class="small muted">Reprint makes a new label (it ends in -R2, -R3 ...): the old label stops working. A net on the rack is stock now: fix it with Undo or OUT. A ready net is not in stock until it is moved to the racks.</div>'
        : '<div class="small muted">Finished more than 3 days ago: the nets are in the Google Sheet (WO nets done, Production).</div>') + '<div id="woFix"></div>';
    el.hidden = false;
    if (scroll) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('woClose').onclick = function () { woView.open = null; el.hidden = true; };
    var d1 = document.getElementById('woDel1'); if (d1) d1.onclick = function () { woDelForm([o.id], false); };
    var c1 = document.getElementById('woDone1'); if (c1) c1.onclick = function () { woCloseForm(o); };
    document.getElementById('woPrAll').onclick = function () { woPrintOrder(o); };
    var all = document.getElementById('woAll'); if (all) all.onclick = function () { woView.all = true; woDetail(false); };
    var ds = document.getElementById('woDueS'); if (ds) ds.onclick = function () { var v = document.getElementById('woDueE').value; o.due = v ? new Date(v).toISOString() : ''; addLog({ type: 'WODUE', who: sess.emp, order: o.id, due: o.due, net: o.net, note: 'Due ' + (o.due ? woWhen(o.due) : 'none') + ' · ' + o.id }); save(); toast('Due time saved.'); viewOrders(); };
    var db = document.getElementById('woDestB'); if (db) db.onclick = function () { woDestForm(o); };
    function bulk(act, k, hit, extra, say) {
      if (!hit.length) return;
      var who = (document.getElementById('woFor') || {}).value || sess.emp;
      hit.forEach(function (x) { woLocal(x, act, who, extra, o); }); woCount(o);
      addLog(Object.assign({ type: 'WOBULK', who: sess.emp, 'for': who, order: o.id, act: act, step: k, nos: hit.map(function (x) { return x.no; }), net: o.net, qty: hit.length, note: say + ', ' + hit.length + ' nets of ' + o.id + (act === 'RECV' || act === 'DONE' ? ' for ' + wname(who) : '') }, extra)); save();
      toast(say + ': ' + hit.length + ' nets.'); woDetail(false);
    }
    el.querySelectorAll('[data-wo-bulk]').forEach(function (b) { b.onclick = function () {
      var k = +b.dataset.k, act = b.dataset.woBulk;
      if (act === 'READY') bulk(act, k, list.filter(function (x) { return x.step === WO_RACK && x.st === 'wait'; }), { dest: o.purpose }, 'Ready for ' + woGoes(o.purpose, o.ref));
      else if (act === 'SHIP') bulk(act, k, list.filter(function (x) { return x.st === 'ready'; }), {}, 'Shipped');
      else bulk(act, k, list.filter(function (x) { return x.step === k && x.st === (act === 'RECV' ? 'wait' : 'recv'); }), {}, WO_STEPS[k] + ': ' + (act === 'RECV' ? 'received' : 'done'));
    }; });
    var mt = document.getElementById('woMoveTop'); if (mt) mt.onclick = function () { // two taps: this adds the nets to stock
      if (!mt.dataset.sure) { mt.dataset.sure = '1'; mt.textContent = 'Tap again: ' + mt.dataset.n + ' nets go into stock, on top of the racks'; mt.classList.add('danger'); return; }
      var hit = list.filter(function (x) { return x.st === 'ready'; });
      hit.forEach(function (x) { var id = woNetId(o, x); S.stock[id] = onHand(id) + 1; shelfAdd(FLOOR2, id, 1); });
      bulk('RACKIN', 6, hit, { loc: FLOOR2 }, 'Moved to the top of the racks');
    };
    el.querySelectorAll('[data-wo-rp]').forEach(function (b) { b.onclick = function () {
      var x = o.nets[+b.dataset.woRp]; if (!x) return;
      x.label = (x.label || 1) + 1; addLog({ type: 'WOREPRINT', who: sess.emp, code: woBase(o, x.no), label: x.label, order: o.id, net: woNetId(o, x), note: 'Label printed again: ' + woCode(o, x) }); save();
      woPrint(o, [x]); woDetail(false);
    }; });
    el.querySelectorAll('[data-wo-fix]').forEach(function (b) { b.onclick = function () { woFixForm(o, o.nets[+b.dataset.woFix]); }; });
    el.querySelectorAll('[data-wo-out]').forEach(function (b) { b.onclick = function () { var x = o.nets[+b.dataset.woOut]; if (x) woNetOutForm(o, x); }; });
  }
  // Mark complete (team 6 Dec 2026, Code.gs v19, WOCLOSE): the nets were made and put into stock by hand, without scans. The nets still
  // in production are closed ("completed by hand") and the order is finished. Stock does not change. Change on a net puts it back.
  function woCloseOn() { return can('Manager') && (!sheetOn() || (S.sheetV || 0) >= WOCLOSE_V); }
  function woLive(x) { return x.st === 'wait' || x.st === 'recv'; }
  function woCloseForm(o) {
    var el = document.getElementById('woFix'); if (!el) return;
    var left = woNetList(o).filter(woLive);
    askSure(el, { what: 'Mark <b>' + esc(o.id) + '</b> complete?<br>' + left.length + ' net' + (left.length > 1 ? 's' : '') + ' still in production ' + (left.length > 1 ? 'are' : 'is') + ' closed as made by hand. <b>Stock does not change</b>: enter the nets with IN or a count if that is not done yet.',
      reasons: ['Made without scanning', 'Stock entered by hand'], acts: [['go', 'Yes, mark complete', true]] }, function (a, why) { woClose(o, why); });
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function woClose(o, why) { woCloseOne(o, why); save(); toast(o.id + ' is complete.'); viewOrders(); }
  function woCloseOne(o, why) { // the nets still in production are closed; one WOCLOSE per order, as the sheet expects
    var left = woNetList(o).filter(woLive); if (!left.length) return 0;
    left.forEach(function (x) { x.st = 'closed'; x.by = sess.emp; x.at = now(); x.note = why; });
    woCount(o);
    addLog({ type: 'WOCLOSE', who: sess.emp, order: o.id, reason: why, net: o.net, qty: 0, note: 'Marked complete: ' + o.id + ' · ' + left.length + ' nets closed, stock unchanged · reason: ' + why });
    return left.length;
  }
  // close many ticked orders at once (team 30 Dec 2026): a warning card first (nets per step, rack nets NOT added to stock, ready nets),
  // a reason, type CLOSE, then Yes. Each order is closed exactly like Mark complete (WOCLOSE); ready nets are shipped only when ticked (WOBULK SHIP).
  function woCloseSum(ids) {
    var m = { orders: [], skip: [], steps: {}, live: 0, ready: 0, readyO: 0, noStock: 0, noStockO: 0 };
    ids.slice().sort().forEach(function (id) {
      var o = S.wo.orders[id]; if (!o) return;
      var l = o.nets ? woNetList(o) : [], live = l.filter(woLive), rd = l.filter(function (x) { return x.st === 'ready'; });
      if (!live.length && !rd.length) { m.skip.push(id); return; }
      m.orders.push(o); m.live += live.length; m.ready += rd.length; if (rd.length) m.readyO++;
      live.forEach(function (x) { var key = x.step >= WO_RACK ? 'packed (last step not scanned)' : (x.st === 'recv' ? 'at ' : 'waiting for ') + woStepName(woNetId(o, x), x.step); m.steps[key] = (m.steps[key] || 0) + 1; });
      if (live.length && o.purpose !== 'Custom' && !woApart(o.purpose)) { m.noStock += live.length; m.noStockO++; }
    });
    return m;
  }
  function woCloseMany(ids) {
    var el = document.getElementById('woDel'); if (!el) return;
    var m = woCloseSum(ids), n = m.orders.length, ord = function (k) { return k === 1 ? 'order' : 'orders'; };
    if (!n) { toast(m.skip.length === 1 ? m.skip[0] + ' has no net left to close.' : 'None of the ticked orders has a net left to close.'); return; }
    var names = m.orders.map(function (o) { return o.id; }), steps = Object.keys(m.steps).map(function (k) { return '<li><b>' + m.steps[k] + '</b> ' + esc(k) + '</li>'; }).join('');
    el.innerHTML = '<div class="card wo-delc"><h3>Mark ' + n + ' ' + ord(n) + ' complete</h3>' +
      '<div class="small">' + (n > 8 ? esc(names.slice(0, 3).join(', ')) + ' … ' + esc(names[n - 1]) : esc(names.join(', '))) + '</div>' +
      (m.live ? '<div class="small"><b>' + m.live + ' net' + (m.live > 1 ? 's' : '') + '</b> still in production ' + (m.live > 1 ? 'are' : 'is') + ' closed as made by hand:</div><ul class="small wo-dellist">' + steps + '</ul>' : '') +
      '<div class="note"><b>Stock does not change.</b>' + (m.noStock ? ' ' + m.noStock + ' net' + (m.noStock > 1 ? 's' : '') + ' of ' + m.noStockO + ' rack or top ' + ord(m.noStockO) + ' ' + (m.noStock > 1 ? 'are' : 'is') + ' <b>not in stock yet</b>: put them in with <b>IN</b> or a count if that is not done.' : '') + '</div>' +
      (m.ready ? '<label class="chk"><input type="checkbox" id="woCmShip"> Also mark the <b>' + m.ready + ' ready net' + (m.ready > 1 ? 's' : '') + '</b> (' + m.readyO + ' ' + ord(m.readyO) + ') as <b>shipped</b>. Leave it off and ' + (m.readyO > 1 ? 'those orders stay' : 'that order stays') + ' open until they ship.</label>' : '') +
      (m.skip.length ? '<div class="small muted">Skipped, nothing left to close: ' + esc(m.skip.length > 6 ? m.skip.slice(0, 5).join(', ') + ' … (' + m.skip.length + ')' : m.skip.join(', ')) + '</div>' : '') +
      '<label class="f">Why<select id="woCmWhy"><option value="">Pick a reason</option><option>Shipped</option><option>Stocked by hand</option><option>Made without scanning</option><option>Other</option></select></label>' +
      '<label class="f" id="woCmOtherL" hidden>Say why<input id="woCmOther" maxlength="100"></label>' +
      '<label class="f">Type CLOSE to confirm<input id="woCmType" autocomplete="off" autocapitalize="characters"></label>' +
      '<div class="row"><button type="button" class="btn primary" id="woCmGo">Yes, close ' + n + ' ' + ord(n) + '</button><button type="button" class="btn" id="woCmBack">Back</button></div><div class="small" id="woCmMsg"></div></div>';
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var why = document.getElementById('woCmWhy'), other = document.getElementById('woCmOtherL');
    why.onchange = function () { other.hidden = why.value !== 'Other'; };
    document.getElementById('woCmBack').onclick = function () { el.innerHTML = ''; };
    document.getElementById('woCmGo').onclick = function () {
      var msg = document.getElementById('woCmMsg'), r = why.value === 'Other' ? 'Other: ' + document.getElementById('woCmOther').value.trim() : why.value;
      if (!why.value || r === 'Other: ') { msg.textContent = 'Pick why first.'; return; }
      if (document.getElementById('woCmType').value.trim().toUpperCase() !== 'CLOSE') { msg.textContent = 'Type CLOSE to confirm.'; return; }
      var sh = document.getElementById('woCmShip'), ship = !!(sh && sh.checked), nets = 0, shipped = 0;
      m.orders.forEach(function (o) {
        nets += woCloseOne(o, r);
        if (!ship) return;
        var hit = woNetList(o).filter(function (x) { return x.st === 'ready'; }); if (!hit.length) return;
        hit.forEach(function (x) { woLocal(x, 'SHIP', sess.emp, {}, o); }); woCount(o); shipped += hit.length;
        addLog({ type: 'WOBULK', who: sess.emp, 'for': sess.emp, order: o.id, act: 'SHIP', step: 6, nos: hit.map(function (x) { return x.no; }), net: o.net, qty: hit.length, note: 'Shipped, ' + hit.length + ' nets of ' + o.id + ' (closed with ' + n + ' orders)' });
      });
      m.orders.forEach(function (o) { delete woView.tick[o.id]; });
      save(); el.innerHTML = '';
      toast(n + ' ' + ord(n) + ' marked complete' + (nets ? ', ' + nets + ' nets closed' : '') + (shipped ? ', ' + shipped + ' shipped' : '') + '. Stock unchanged.');
      viewOrders();
    };
  }
  // a manager takes one net out of a custom order (a customer cancelled it): the order gets smaller (Code.gs v18, WONETDEL)
  function woNetOutForm(o, x) {
    var el = document.getElementById('woFix'); if (!el) return;
    var sb = cusSubOf(o, x), left = woNetList(o).filter(function (y) { return y !== x && cusSubOf(o, y) === sb; }).length;
    askSure(el, { what: 'Take <b>' + esc(woShowCode(o, x)) + '</b> (' + esc(woNetText(woNetId(o, x))) + ') out of ' + esc(o.id) + '?<br>' + esc(o.id) + ' goes from ' + o.qty + ' to ' + (o.qty - 1) + ' nets.' +
      (x.st !== 'wait' || x.step ? ' This net is ' + esc(woWhere(x, o).toLowerCase()) + '.' : '') + (left ? '' : ' It is the last net of ' + esc(sb.id || '') + ': that order goes back to the order sheet and can be sent again.') + ' Its label stops working.',
      reasons: ['Customer cancelled', 'Sent by mistake'], acts: [['go', 'Yes, take it out', true]] }, function (a, why) { woNetOut(o, x, why); });
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function woNetOut(o, x, why) {
    var code = woCode(o, x), sb = cusSubOf(o, x), id = woNetId(o, x), shown = woShowCode(o, x);
    delete o.nets[x.no]; o.qty--;
    var per = {}; woNetList(o).forEach(function (y) { var k = woNetId(o, y); per[k] = (per[k] || 0) + 1; });
    o.lines = Object.keys(per).map(function (k) { return { net: k, qty: per[k] }; });
    if (o.custom && o.custom.subs && !woNetList(o).some(function (y) { return cusSubOf(o, y) === sb; })) o.custom.subs = o.custom.subs.filter(function (z) { return z !== sb; });
    addLog({ type: 'WONETDEL', who: sess.emp, order: o.id, codes: [code], reason: why, net: id, note: 'Taken out of ' + o.id + ': ' + shown + ' · reason: ' + why });
    if (o.qty <= 0) { delete woState().orders[o.id]; woView.open = null; } else woCount(o);
    var sn = (x.step > 0 || x.st !== 'wait') && cusStock(id); woView.instock = sn ? { id: sn.id, from: shown } : null; // a made net in a stock size can go into stock
    save(); toast('Taken out: ' + (o.qty > 0 ? o.id + ' has ' + o.qty + ' nets now.' : o.id + ' had no nets left and is gone.')); viewOrders();
  }
  // a custom net that is a stock size (window racks, phase 3): 90x120 cm Black, a 3x4 ft window, a door size. Null when it is not one.
  function cusStock(id) {
    var c = cusNet(id); if (!c) return null; var col = c.col.charAt(0) + c.col.slice(1).toLowerCase(), a = Number(c.h), b = Number(c.w), n = null;
    if (!c.door && (c.unit === 'CM' || c.unit === 'FT')) n = winFrom(a, b, c.unit === 'FT', col);
    if (c.door && c.unit === 'CM') n = NETS.filter(function (x) { return !isWin(x) && x.size === Math.max(a, b) + 'x' + Math.min(a, b) && x.color === col; })[0] || null;
    return n && netVisible(n) ? n : null;
  }
  function woInStockHtml() {
    var v = woView.instock, n = v && BY_ID[v.id]; if (!n) return '';
    return '<div class="note wo-instock">Taken out: <b>' + esc(v.from) + '</b> is <b>' + esc(netLabel(n)) + '</b>, a stock size. Already made? Put it in stock: the app opens <b>IN</b> on ' + esc(pickBox(n)) + '. ' + tipBtn('WOINSTOCK') +
      '<div class="row"><button type="button" class="btn primary" id="woInGo">Put it in stock</button><button type="button" class="btn" id="woInNo">No</button></div></div>';
  }
  function woDestForm(o) { // manager: change where the whole order goes (purpose, FBA shipment ID or buyer, comment)
    var el = document.getElementById('woDestF'); if (!el) return;
    el.innerHTML = '<div class="card wo-fixc"><b>Where ' + esc(o.id) + ' goes</b><div class="row" style="align-items:flex-end"><label class="f">After Packing<select id="woDP">' + WO_PURP.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === (o.purpose || 'Rack') ? ' selected' : '') + '>' + esc(p[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">FBA shipment ID or buyer<input id="woDR" maxlength="60" value="' + esc(o.ref || '') + '"></label><label class="f" style="flex:1">Comment<input id="woDN" maxlength="200" value="' + esc(o.note || '') + '"></label>' +
      '<button class="btn primary" type="button" id="woDGo">Save</button><button class="btn" type="button" id="woDNo">Cancel</button></div><div class="small muted">Nets already ready (not in stock) follow the new FBA shipment ID, buyer or hold. Nets already on the rack stay in stock.</div></div>';
    document.getElementById('woDNo').onclick = function () { el.innerHTML = ''; };
    document.getElementById('woDGo').onclick = function () {
      var p = document.getElementById('woDP').value, ref = woApart(p) && p !== 'Hold' ? document.getElementById('woDR').value.trim() : '', note = document.getElementById('woDN').value.trim(), was = woGoes(o.purpose || 'Rack', o.ref);
      o.purpose = p; o.ref = ref; o.note = note;
      if (woApart(p)) woNetList(o).forEach(function (x) { if (x.st === 'ready') { x.dest = p; x.ref = ref; } });
      addLog({ type: 'WODEST', who: sess.emp, order: o.id, purpose: p, ref: ref, comment: note, net: o.net, reason: 'Changed on the Work orders page', note: 'Goes to: ' + was + ' → ' + woGoes(p, ref) + ' · ' + o.id }); save();
      toast('Saved: ' + o.id + ' goes to ' + woGoes(p, ref) + '.'); viewOrders();
    };
  }
  function woFixForm(o, x) { // manager: put a net at any step (move back, fix a wrong scan, bring back a rejected net)
    var el = document.getElementById('woFix'); if (!el || !x) return;
    var opts = []; WO_STEPS.forEach(function (s, k) { opts.push([k + '|wait', 'Waiting for ' + s]); if (k < WO_RACK) opts.push([k + '|recv', 'Received at ' + s]); }); opts.push(['0|rejected', 'Rejected']);
    el.innerHTML = '<div class="card wo-fixc"><b>Change ' + esc(woCode(o, x)) + '</b> · now: ' + esc(woWhere(x, o)) + '<div class="row" style="align-items:flex-end"><label class="f">Put it at<select id="woFixTo">' + opts.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === x.step + '|' + x.st ? ' selected' : '') + '>' + esc(p[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f" style="flex:1">Why<input id="woFixWhy" maxlength="80" placeholder="e.g. scanned the wrong net"></label><button class="btn primary" type="button" id="woFixGo">Save</button><button class="btn" type="button" id="woFixNo">Cancel</button></div></div>';
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('woFixNo').onclick = function () { el.innerHTML = ''; };
    document.getElementById('woFixGo').onclick = function () {
      var v = document.getElementById('woFixTo').value.split('|'), why = document.getElementById('woFixWhy').value.trim(), k = +v[0], st = v[1];
      if (!why) { toast('Type why.'); return; }
      if (st !== 'rejected') { for (var i = k; i < 5; i++) x.db[i] = ''; x.step = k; } else x.note = why;
      x.st = st; x.by = sess.emp; x.at = now(); woCount(o);
      addLog({ type: 'WOSET', who: sess.emp, codes: [woBase(o, x.no)], step: k, status: st, reason: why, order: o.id, net: woNetId(o, x), note: 'Changed ' + woBase(o, x.no) + ': ' + woWhere(x, o) + ' · reason: ' + why }); save();
      toast('Saved.'); woDetail(false);
    };
  }

  // ---- production numbers (managers and the owner): who did what, per step, per day; where nets pile up; orders on time ----
  function woDay(d) { return d.getFullYear() + '-' + woPad(d.getMonth() + 1, 2) + '-' + woPad(d.getDate(), 2); }
  function woDaysAgo(k) { var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - k); return woDay(d); }
  function woPile() { // nets waiting and received at each step, in the open orders
    var w = [0, 0, 0, 0, 0, 0], r = [0, 0, 0, 0, 0];
    woOpen().forEach(function (o) { woNetList(o).forEach(function (x) { if (x.st === 'wait' && x.step <= WO_RACK) w[x.step]++; if (x.st === 'recv') r[x.step]++; }); });
    return { w: w, r: r };
  }
  function woBoard() { // dashboard: where the nets are right now, and where they pile up
    var p = woPile(), tot = p.w.reduce(function (a, b) { return a + b; }, 0) + p.r.reduce(function (a, b) { return a + b; }, 0), max = Math.max.apply(null, WO_STEPS.map(function (s, k) { return p.w[k] + (p.r[k] || 0); }));
    return '<div class="card"><h3><a href="#production">Production now</a></h3>' + (tot ? '<div class="wo-board">' + WO_STEPS.map(function (s, k) {
      var q = p.w[k] + (p.r[k] || 0);
      return '<div class="wo-col' + (q && q === max ? ' pile' : '') + '"><div class="wo-cn">' + q + '</div><div class="wo-cs">' + esc(s) + '</div><div class="small">' + p.w[k] + ' waiting' + (k < WO_RACK ? ' · ' + p.r[k] + ' in work' : '') + '</div></div>';
    }).join('') + '</div><div class="small muted">The step with the most nets (marked) is where work piles up.</div>' : '<div class="small muted">No nets in production. Make a work order on the <a href="#orders">Work orders</a> page.</div>') + '</div>';
  }
  var prodView = { from: 0, to: 0 };
  function viewProduction() {
    var D = (woState().daily || []), periods = [['Today', 0, 0], ['Yesterday', 1, 1], ['Last 7 days', 6, 0], ['Last 30 days', 29, 0]];
    var from = woDaysAgo(prodView.from), to = woDaysAgo(prodView.to), rows = D.filter(function (r) { return r.day >= from && r.day <= to; });
    var ppl = {}, steps = WO_STEPS;
    rows.forEach(function (r) {
      var p = ppl[r.who] = ppl[r.who] || { name: r.name || wname(r.who), s: {}, rej: 0, rw: 0, days: {} };
      var s = p.s[r.step] = p.s[r.step] || { done: 0, min: 0, timed: 0 }; s.done += r.done; s.min += r.min; s.timed += r.timed; p.rej += r.rej; p.rw += r.rework;
      if (r.first && r.last) { var d = p.days[r.day] = p.days[r.day] || { a: r.first, b: r.last }; if (r.first < d.a) d.a = r.first; if (r.last > d.b) d.b = r.last; }
    });
    var pRows = Object.keys(ppl).sort(function (a, b) { return ppl[a].name < ppl[b].name ? -1 : 1; }).map(function (id) {
      var p = ppl[id], days = Object.keys(p.days), hrs = days.reduce(function (a, d) { return a + (new Date(p.days[d].b) - new Date(p.days[d].a)) / 36e5; }, 0);
      return '<tr><td>' + esc(p.name) + '</td>' + steps.map(function (s) { var x = p.s[s]; return '<td>' + (x && x.done ? '<b>' + x.done + '</b>' + (x.timed ? '<span class="small muted"> · ' + Math.round(x.min / x.timed) + ' min</span>' : '') : '') + '</td>'; }).join('') +
        '<td>' + (p.rej || '') + '</td><td>' + (p.rw || '') + '</td><td>' + days.length + '</td><td>' + hrs.toFixed(1) + '</td></tr>';
    }).join('');
    var perDay = {}; D.forEach(function (r) { if (r.day < woDaysAgo(13)) return; var d = perDay[r.day] = perDay[r.day] || {}; d[r.step] = (d[r.step] || 0) + r.done; });
    var dRows = Object.keys(perDay).sort().reverse().map(function (d) { return '<tr><td>' + esc(new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })) + '</td>' + steps.map(function (s) { return '<td>' + (perDay[d][s] || '') + '</td>'; }).join('') + '</tr>'; }).join('');
    var wk = function (a, b) { var t = 0; D.forEach(function (r) { if (r.day >= woDaysAgo(a) && r.day <= woDaysAgo(b) && r.step === 'Rack-in') t += r.done; }); return t; };
    var orders = Object.keys(woState().orders).map(function (k) { return S.wo.orders[k]; }), fin = orders.filter(function (o) { return o.state === 'done' && o.finished && Date.now() - new Date(o.finished) < 30 * 864e5; });
    var dueFin = fin.filter(function (o) { return o.due; }), onTime = dueFin.filter(function (o) { return o.finished <= o.due; }).length, lead = fin.length ? fin.reduce(function (a, o) { return a + (new Date(o.finished) - new Date(o.created)) / 36e5; }, 0) / fin.length : 0;
    var late = orders.filter(woLate), bySize = {};
    orders.forEach(function (o) { if (o.nets) woNetList(o).forEach(function (x) { var n = BY_ID[woNetId(o, x)]; if (n && x.st === 'racked') bySize[n.size] = (bySize[n.size] || 0) + 1; }); else { var n = BY_ID[o.net]; if (n && o.racked) bySize[n.size] = (bySize[n.size] || 0) + o.racked; } });
    var p = woPile();
    h('<div class="row" style="justify-content:space-between;align-items:flex-end"><h2>Production</h2><div class="row" style="align-items:flex-end"><label class="f">Month<input id="prMonth" type="month" value="' + woDaysAgo(0).slice(0, 7) + '"></label><button class="btn" id="prDl" type="button">Download month (.xlsx)</button></div></div><div class="small" id="prMsg"></div>' +
      (sheetOn() && !woOn() ? '<div class="note">' + esc(OLD_SHEET) + 'there are no production numbers yet.</div>' : '') +
      '<div class="grid">' + kpi(woOpen().length, 'Open work orders', '') + kpi(late.length, 'Late orders', late.length ? 'bad' : 'ok') + kpi(dueFin.length ? Math.round(100 * onTime / dueFin.length) + '%' : '—', 'On time (finished, last 30 days)', '') +
      kpi(fin.length ? (lead < 48 ? lead.toFixed(1) + ' h' : (lead / 24).toFixed(1) + ' days') : '—', 'Label to rack, average', '', 'PRODL2R') + kpi(wk(6, 0), 'On the rack, last 7 days', '') + kpi(wk(13, 7), 'On the rack, the 7 days before', '') + '</div>' +
      woBoard() +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:center"><h3>Who did what</h3><div class="row">' + periods.map(function (x) { return '<button type="button" class="btn' + (prodView.from === x[1] && prodView.to === x[2] ? ' primary' : '') + '" data-pr="' + x[1] + '|' + x[2] + '">' + x[0] + '</button>'; }).join('') + '</div></div>' +
      '<div class="small muted">Nets done at each step, with the average minutes from Received to Done. Rejects and rework: nets of this person that were rejected or sent back later. Hours: first to last scan of each day. Every size counts the same.</div>' +
      '<div class="tablewrap"><table><thead><tr><th>Name</th>' + steps.map(function (s) { return '<th>' + esc(s) + '</th>'; }).join('') + '<th>Rejects</th><th>Rework</th><th>Days</th><th>Hours</th></tr></thead><tbody>' + (pRows || '<tr><td colspan="' + (steps.length + 5) + '" class="muted">No scans in this time.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="grid2"><div class="card"><h3>Nets done per day</h3><div class="tablewrap"><table class="tbl-tight"><thead><tr><th>Day</th>' + steps.map(function (s) { return '<th>' + esc(s) + '</th>'; }).join('') + '</tr></thead><tbody>' + (dRows || '<tr><td colspan="7" class="muted">Nothing yet.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="card"><h3>Orders</h3>' + (late.length ? '<div class="small"><b>Late:</b> ' + late.map(function (o) { return '<a href="#orders" data-pr-o="' + esc(o.id) + '">' + esc(o.id) + '</a> (' + esc(woWhat(o)) + ', due ' + esc(woWhen(o.due)) + ')'; }).join(', ') + '</div>' : '<div class="small">No late orders.</div>') +
      '<h3>On the rack by size</h3><div class="small">' + (Object.keys(bySize).sort().map(function (s) { return esc(s) + ': <b>' + bySize[s] + '</b>'; }).join(' · ') || 'Nothing yet.') + '</div>' +
      '<div class="small muted">From open orders and orders finished in the last 30 days.</div></div></div>');
    app.querySelectorAll('[data-pr]').forEach(function (b) { b.onclick = function () { var v = b.dataset.pr.split('|'); prodView.from = +v[0]; prodView.to = +v[1]; viewProduction(); }; });
    app.querySelectorAll('[data-pr-o]').forEach(function (a) { a.onclick = function () { woView.open = a.dataset.prO; woView.filter = 'open'; woView.tab = 'list'; woView.keep = true; }; });
    document.getElementById('prDl').onclick = function () {
      var m = document.getElementById('prMonth').value, msg = document.getElementById('prMsg');
      if (!/^\d{4}-\d{2}$/.test(m)) { msg.textContent = 'Pick a month.'; return; }
      var go = function (daily) {
        var rows = [['Day', 'Employee', 'Name', 'Step', 'Received', 'Done', 'Average minutes', 'Rejects caused', 'Rework caused', 'First scan', 'Last scan']].concat(daily.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : a.name < b.name ? -1 : 1; }).map(function (r) {
          return [r.day, r.who, r.name, r.step, r.recv, r.done, r.timed ? Math.round(10 * r.min / r.timed) / 10 : '', r.rej, r.rework, r.first ? new Date(r.first).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '', r.last ? new Date(r.last).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''];
        }));
        var a = document.createElement('a'); a.href = URL.createObjectURL(xlsx(rows)); a.download = 'ArmorX-production-' + m + '.xlsx'; a.click(); msg.textContent = daily.length ? 'Downloaded ' + daily.length + ' rows.' : 'No production in ' + m + '.';
      };
      if (!sheetOn()) { go(D.filter(function (r) { return r.day.indexOf(m) === 0; })); return; }
      msg.textContent = 'Loading ' + m + '…';
      fetch(sheetUrl() + '?t=' + encodeURIComponent(S.auth.t) + '&prod=' + encodeURIComponent(m)).then(function (r) { return r.json(); }).then(function (d) { if (!d.ok) { msg.textContent = d.error || 'Could not load it.'; return; } go(d.daily || []); }).catch(function () { msg.textContent = 'No internet: try again when you are online.'; });
    };
  }

  // ---------- setup labels ----------
  function viewPrint() {
    // one short choice for every print on this page (owner 19 Dec 2026): Doors · Windows and exhaust · Everything, remembered per phone
    var pt = winOn() ? (S.settings.printType || 'Door') : 'Door';
    var sides = pt === 'Door' ? DOOR_SIDES : pt === 'Win' ? ALL_SIDES.filter(function (x) { return sideType(x) !== 'Door'; }) : ALL_SIDES;
    h('<h2>Setup labels</h2>' + (winOn() ? '<div class="card pt-card"><div class="row" style="align-items:center"><b>Print for</b><div class="seg" role="tablist">' + [['Door', 'Doors'], ['Win', 'Windows and exhaust'], ['All', 'Everything']].map(function (x) { return '<button type="button" class="seg-b' + (x[0] === pt ? ' on' : '') + '" data-pt="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' + tipBtn('PRINTFOR') + '</div><div class="small muted">Side signs, the rack layout sheet and shelf labels below follow this choice. Then pick all sides, or one side to replace a lost label.</div></div>' : '') + '<div class="note">Print these once. Shelf labels (size and color big, box code small: one on the shelf edge, one on the front of the box) and badges are 50 × 25 mm. Work order net labels print from Work orders. All barcodes are Code 128, which every USB scanner reads.</div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h3>Cheat sheet</h3><button class="btn primary" id="pH">Print cheat sheet</button></div><div class="small muted">What every screen, button and number means, on one A4 page. More answers on the <a href="#help">Help</a> page.</div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h3>Worker badges</h3><button class="btn primary" id="pW">Print all badges</button></div><details class="pv"><summary>Show preview</summary><div class="labels-preview" id="prevW"></div></details></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h3>Command sheet</h3><button class="btn primary" id="pC">Print commands</button></div><div class="small muted">Includes the TOP label (extra stock on top of the racks).</div><details class="pv"><summary>Show preview</summary><div class="labels-preview" id="prevC"></div></details></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-end"><h3>Side signs</h3><div class="row" style="align-items:flex-end"><label class="f">Which side<select id="sSide"><option value="">All ' + sides.length + ' sides</option>' + sides.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></label><button class="btn primary" id="pSB">Big: 1 per A4 landscape</button><button class="btn" id="pS">Small: 3 per A4</button></div></div><div class="small muted">One sign at the end of each rack side: the side code and its size range. Big prints one sign on a whole A4 page, landscape. Small prints 3 per A4 page, portrait: cut along the borders. Laminate.</div><details class="pv"><summary>Show preview</summary><div class="signs-preview" id="prevS"></div></details></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-end"><h3>Rack layout sheet</h3><div class="row" style="align-items:flex-end"><label class="f">Which side<select id="rSide"><option value="">All ' + sides.length + ' sides</option>' + sides.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></label><button class="btn primary" id="pR">Print layout</button></div></div><div class="small muted">A picture of each rack side with the size and color of every box, one A4 landscape page per side. Give it to whoever puts the boxes on the racks.</div><details class="pv"><summary>Show preview</summary><div class="rsheet-preview" id="prevR"></div></details></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-end"><h3>Shelf labels</h3><div class="row" style="align-items:flex-end"><label class="f">Side<select id="pSide">' + sides.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '<option value="">All ' + sides.length + ' sides</option></select></label><button class="btn primary" id="pL">Print</button></div></div><div class="small muted" id="cntL"></div><details class="pv"><summary>Show preview</summary><div class="labels-preview" id="prevL"></div></details></div>');
    S.workers.forEach(function (w) { document.getElementById('prevW').appendChild(badgeLabel(w)); });
    COMMANDS.forEach(function (c) { document.getElementById('prevC').appendChild(cmdLabel(c)); });
    document.getElementById('prevC').appendChild(floorLabel());
    sides.slice(0, 2).forEach(function (sd) { document.getElementById('prevS').appendChild(sideSign(sd)); });
    function pickSides(id) { var v = document.getElementById(id).value; return v ? [v] : sides; }
    document.getElementById('pS').onclick = function () { printLabels(pickSides('sSide').map(function (sd) { return sideSign(sd); }), 'A4P'); };
    document.getElementById('pSB').onclick = function () { printLabels(pickSides('sSide').map(function (sd) { return sideSign(sd, true); }), 'A4'); };
    function drawR() { var el = document.getElementById('prevR'); el.innerHTML = ''; el.appendChild(rackSheet(pickSides('rSide')[0])); }
    document.getElementById('rSide').onchange = drawR; drawR();
    document.getElementById('pR').onclick = function () { printLabels(pickSides('rSide').map(rackSheet), 'A4'); };
    function codesFor(side) { return Object.keys(BOXES).concat(Object.keys(RETURNS)).filter(function (k) { return k.indexOf(side + '-') === 0; }).sort(sideOrder); }
    function labelKeys(v) { var out = []; (v ? [v] : sides).forEach(function (sd) { codesFor(sd).forEach(function (c) { out.push(c); }); if (sideType(sd) !== 'Door') out.push('TOP:' + sd); }); return out; }
    function labelsFor(v, max) { // every box label of the chosen sides (window sides: the Returns boxes too, and one TOP label for above that side)
      return labelKeys(v).slice(0, max || 1e9).map(function (c) { return /^TOP:/.test(c) ? topSideLabel(c.slice(4)) : RETURNS[c] ? returnLabel(c) : boxLabel(c); });
    }
    function drawL() { var side = document.getElementById('pSide').value, n = labelKeys(side).length, el = document.getElementById('prevL'); el.innerHTML = ''; labelsFor(side, 12).forEach(function (c) { el.appendChild(c); }); document.getElementById('cntL').textContent = n + ' labels ' + (side ? 'on side ' + side : 'on all ' + sides.length + ' sides') + (n > 12 ? ' (preview shows the first 12)' : '') + '.'; }
    document.getElementById('pSide').onchange = drawL; drawL();
    document.getElementById('pH').onclick = function () { printLabels([cheatSheet()], 'A4P'); };
    document.getElementById('pW').onclick = function () { printLabels(S.workers.map(badgeLabel), '50x25'); };
    document.getElementById('pC').onclick = function () { printLabels(COMMANDS.map(cmdLabel).concat([floorLabel()]), '50x25'); };
    document.getElementById('pL').onclick = function () { printLabels(labelsFor(document.getElementById('pSide').value), '50x25'); };
    app.querySelectorAll('[data-pt]').forEach(function (b) { b.onclick = function () { S.settings.printType = b.dataset.pt; save(); viewPrint(); }; });
  }

  // ---------- help: type a question, matching answers show (built-in answers in data/help.js, no AI, nothing sent anywhere) ----------
  var HELP_STOP = ' a an the is are am do does did i me my we to of on for and or it this that what whats how why where when which can should who mean means meaning show shows tell about there here be with please ';
  var HELP_SYN = { take: 'out', remove: 'out', minus: 'out', put: 'in', add: 'in', store: 'in', mistake: 'undo', wrong: 'undo', delete: 'undo', capacity: 'room holds', space: 'room holds', full: 'room holds full', extra: 'top', above: 'top', colour: 'color', colours: 'colors', login: 'sign', password: 'pin', backup: 'backup snapshot', excel: 'excel xlsx', address: 'code', location: 'code', label: 'label print' };
  function helpWords(t) {
    return String(t || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/×/g, 'x').replace(/[^a-z0-9\-+ ]+/g, ' ').split(/\s+/).filter(function (w) { return w && HELP_STOP.indexOf(' ' + w + ' ') < 0; });
  }
  function helpSearch(text) {
    var qs = helpWords(text), all = [];
    qs.forEach(function (w) { all.push(w); if (HELP_SYN[w]) HELP_SYN[w].split(' ').forEach(function (x) { all.push(x); }); });
    if (!all.length) return [];
    return (window.HELP_QA || []).filter(helpSeen).map(function (e) {
      var title = helpWords(e.q), head = helpWords(e.k + ' ' + e.t), body = helpWords(e.a), sc = 0, phrase = qs.join(' ');
      all.forEach(function (w) {
        var near = function (x) { return x === w || (w.length >= 3 && x.indexOf(w) === 0); };
        if (title.some(near)) sc += 4; else if (head.some(near)) sc += 2; else if (body.some(near)) sc += 1;
      });
      if (qs.length > 1 && title.join(' ').indexOf(phrase) >= 0) sc += 10; // the whole question matches this title
      return { e: e, sc: sc };
    }).filter(function (x) { return x.sc > 0; }).sort(function (a, b) { return b.sc - a.sc; }).slice(0, 8).map(function (x) { return x.e; });
  }
  function helpSeen(e) { return (!e.w || winOn()) && (!e.amz || amzOk()); } // window answers only once window racks are open for this person
  function helpLive(text) { // answers made from the live data: a box code or a size typed in the search
    var out = [], t = String(text || '').toUpperCase().replace(/×/g, 'X');
    var m = /\b([A-Q])\s*([LRFB])\s*-?\s*C\s*(\d)\s*-?\s*R\s*(\d)\b/.exec(t);
    if (m) {
      var code = m[1] + m[2] + '-C' + m[3] + '-R' + m[4], bx = BOXES[code], ns = bx ? netsAt(code).filter(netVisible) : [];
      if (RETURNS[code] && winOn()) out.push({ q: 'Box ' + code, a: esc(locHint(code)) + '.<br>This is a <b>Returns</b> box (row 5 of the window racks). It stays empty for now.' });
      else if (!bx || ns.length || !isWin(netsAt(code)[0])) out.push({ q: 'Box ' + code, a: esc(locHint(code)) + '.<br>' + (ns.length ? ns.map(function (n) {
        return '<b>' + esc(netLabel(n)) + '</b> · ' + (bx.role === 'backup' ? 'BACKUP' : 'PICK') + ' box · in this box ' + (S.shelf[countKey(code, n.id)] ? counted(code, n.id) : '—') + (boxCap(code, n.id) ? ' · box holds ' + boxCap(code, n.id) : '') + ' · on top of racks ' + counted(FLOOR2, n.id) + ' · total ' + onHand(n.id);
      }).join('<br>') : 'This box is not in use.') });
    }
    var z = /\b(\d{1,3}(?:\.\d)?)\s*(?:FT)?\s*[X*\s]\s*(\d{1,3}(?:\.\d)?)\b/.exec(t);
    if (z && !m) {
      var col = /BLACK/.test(t) ? 'Black' : /BROWN/.test(t) ? 'Brown' : /GREY|GRAY/.test(t) ? 'Grey' : /CREAM/.test(t) ? 'Cream' : /WHITE/.test(t) ? 'White' : /YELLOW/.test(t) ? 'Yellow' : '';
      var hits = sizeHits(z[1] + ' ' + z[2]).filter(function (x) { return x.exact; });
      if (!hits.length && Number(z[1]) >= 100) out.push({ q: 'Size ' + z[1] + 'x' + z[2], a: 'No net size ' + esc(z[1] + 'x' + z[2]) + '. Check the size on the net.' });
      hits.forEach(function (x) {
        if (x.made) { out.push({ q: 'Window ' + szText(x.size), a: 'No rack box for this size. Its nets are kept <b>only on top</b> of the racks, above the side of the nearest size.' }); return; }
        var nets = NETS.filter(function (n) { return n.size === x.size && n.type === x.type && netVisible(n) && (!col || n.color === col); });
        out.push({ q: (x.type === 'Door' ? 'Size ' + x.size : x.type + ' ' + szText(x.size)) + (col ? ' ' + col : ''), a: nets.length ? nets.map(function (n) {
          var hs = homeOf(n);
          return '<b>' + esc(netLabel(n)) + '</b> · ' + (hs.length ? 'box ' + hs.map(function (c) { return '<b>' + esc(c) + '</b> (' + counted(c, n.id) + ')'; }).join(', ') : 'top only, ' + esc(topWhere(n))) + ' · on top ' + counted(FLOOR2, n.id) + ' · total ' + onHand(n.id) + (hs.length ? '<br><span class="small muted">' + esc(locHint(n.pick)) + '</span>' : '');
        }).join('<br>') : 'No ' + esc(col) + ' net in this size.' });
      });
    }
    return out;
  }
  function cheatSheet() { // printable cheat sheet, one A4 page, solid black
    var el = document.createElement('div'); el.className = 'cheat';
    el.innerHTML = '<h1>ArmorX Inventory · cheat sheet</h1><div class="ch-sub">Question not here? Open <b>Help</b> in the app and type it, or type a box code (AL-C5-R3) or a size (210 90).</div><div class="ch-cols">' +
      (window.HELP_SHEET || []).filter(helpSeen).map(function (sec) { return '<section><h2>' + esc(sec.h) + '</h2><table>' + sec.rows.map(function (r) { return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</table></section>'; }).join('') + '</div>';
    return el;
  }
  function viewHelp() {
    var start = decodeURIComponent(((location.hash || '').split('?q=')[1] || '').replace(/\+/g, ' '));
    var topics = (window.HELP_TOPICS || []).filter(function (t) { return (t !== 'Window and exhaust racks' || winOn()) && (t !== 'Amazon orders' || amzOk()); });
    h('<div class="row" style="justify-content:space-between;align-items:flex-end"><h2>Help</h2><button class="btn" id="hPrint">Print cheat sheet</button></div>' +
      '<div class="card help-ver" id="hVer"></div>' +
      '<div class="card nl-card"><label class="nl-tg"><input type="checkbox" id="nlTg"' + (newLook() ? ' checked' : '') + '><span class="tg"></span><span><b>New look</b></span></label>' + tipBtn('NEWLOOK') +
      '<div class="small">' + (newLook() ? 'You are trying the new look: steps 1, 2, 3 and fewer taps. Turn it off any time.' : 'Try the new look: steps 1, 2, 3 and fewer taps. Turn it off any time.') + ' Your scans and numbers stay the same. <a href="#feedback">Tell us: old or new?</a></div></div>' +
      '<label class="f help-q">Type your question, a box code or a size<input id="hq" type="search" autocomplete="off" placeholder="e.g. room for 20, undo, AL-C5-R3, 210 90"></label>' +
      '<div class="help-chips">' + topics.map(function (t) { return '<button type="button" class="btn" data-ht="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
      '<div id="hOut"></div>');
    helpVersion();
    document.getElementById('nlTg').onchange = function () { setLook(this.checked); toast(this.checked ? 'New look is on. Turn it off here any time.' : 'Back to the old look.'); viewHelp(); };
    var inp = document.getElementById('hq'), outEl = document.getElementById('hOut');
    function item(e, open) { return '<details class="card help-a"' + (open ? ' open' : '') + '><summary>' + esc(e.q) + '</summary><div>' + e.a + '</div></details>'; }
    function draw(topic) {
      var v = inp.value.trim(), live = helpLive(v), hits = v ? helpSearch(v) : [];
      if (topic) { outEl.innerHTML = '<h3>' + esc(topic) + '</h3>' + (window.HELP_QA || []).filter(function (e) { return e.t === topic && helpSeen(e); }).map(function (e) { return item(e, false); }).join(''); return; }
      if (!v) { outEl.innerHTML = '<div class="small muted">Tap a topic above, or type a few words. Example: <b>not in a box</b>, <b>box full</b>, <b>undo</b>.</div>'; return; } // owner 2 Dec 2026: answers show after a tap or a search, not all at once
      outEl.innerHTML = live.map(function (e) { return item(e, true); }).join('') + hits.map(function (e, i) { return item(e, i < 2 && !live.length); }).join('') +
        (live.length || hits.length ? '' : '<div class="card small">No answer found for "' + esc(v) + '". Try fewer or other words, or tap a topic above. Still stuck? Ask your manager.</div>');
    }
    inp.oninput = function () { draw(); };
    app.querySelectorAll('[data-ht]').forEach(function (b) { b.onclick = function () { inp.value = ''; draw(b.dataset.ht); }; });
    document.getElementById('hPrint').onclick = function () { printLabels([cheatSheet()], 'A4P'); };
    inp.value = start; draw(); if (!TOUCH) inp.focus();
  }

  // ---------- log ----------
  // Scan log (owner 2 Dec 2026): search, today or all, and a manager can undo one scan with a reason (same checks as undo).
  var logView = { q: '', today: true };
  function logUndoPlan(e) { // what undoing this scan puts back, or { no: why } when it cannot be undone here
    if (!e || isUndone(e)) return null;
    var n = BY_ID[e.net], q = Number(e.qty) || 0, loc = e.loc === '2F' ? FLOOR2 : (e.loc || ''), top = loc === FLOOR2;
    if (e.type === 'WOIN') return n ? { wo: true, n: n, q: 1, loc: loc } : null;
    if (['BOXADD', 'OUT', 'FBA', 'RETURN', 'PICKED', 'MOVE', 'BOXQTY'].indexOf(e.type) < 0 || !n) return null;
    var r = { n: n, stock: {}, put: [], parts: null, picks: {} }, sign = 0;
    if (e.type === 'BOXQTY') { if (e.was == null) return null; var d = q - Number(e.was); r.stock[n.id] = -d; if (loc) r.put.push([loc, -d]); }
    else if (e.type === 'MOVE') { var fr = e.from === '2F' ? FLOOR2 : e.from; r.put.push([loc, -q]); if (fr) r.put.push([fr, q]); if (fr === FLOOR2) r.parts = { add: e.partDel || [], del: e.partAdd || [] }; }
    else if (e.type === 'PICKED') { r.picks[e.list + '|' + n.id] = -q; if (loc) r.put.push([loc, q]); }
    else { sign = e.type === 'BOXADD' || e.type === 'RETURN' ? -1 : 1; r.stock[n.id] = sign * q; if (loc) r.put.push([loc, sign * q]); }
    if (top && e.type !== 'MOVE' && e.type !== 'BOXQTY') r.parts = sign < 0 ? { add: [], del: e.partAdd || [] } : { add: e.partDel || [], del: e.partAdd || [] };
    if (top && !r.parts) r.parts = { add: [], del: [] };
    var low = Object.keys(r.stock).filter(function (id) { return onHand(id) + r.stock[id] < 0; });
    if (low.length) return { no: 'stock of ' + netLabel(n) + ' would go below 0 (' + onHand(n.id) + ' now). Change the box number on the Rack map instead.' };
    var lowB = r.put.filter(function (x) { return x[1] < 0 && S.shelf[countKey(x[0], n.id)] && counted(x[0], n.id) < -x[1]; })[0];
    if (lowB) return { no: (lowB[0] === FLOOR2 ? 'the top of the racks' : 'box ' + lowB[0]) + ' has only ' + counted(lowB[0], n.id) + ' now. Change the box number on the Rack map instead.' };
    return r;
  }
  function logUndo(e, reason) {
    var r = logUndoPlan(e); if (!r || r.no) return false;
    var n = r.n, ev;
    if (r.wo) {
      S.stock[n.id] = Math.max(0, onHand(n.id) - 1); if (r.loc) shelfAdd(r.loc, n.id, -1, true);
      ev = { type: 'WOUNDO', who: sess.emp, undoes: e.id, reason: reason, order: e.wo, net: n.id, note: 'Undo ' + (e.note || 'rack-in') + ' · reason: ' + reason };
    } else {
      ev = { type: 'UNDO', who: sess.emp, undoes: e.id, undoType: e.type, reason: reason, net: n.id, loc: e.loc || '', stock: r.stock, boxes: {}, counts: {}, note: 'Undo ' + undoWhat(e) + ' (' + wname(e.who) + ', ' + fmtT(e.t) + ') · reason: ' + reason };
      Object.keys(r.stock).forEach(function (id) { S.stock[id] = onHand(id) + r.stock[id]; ev.qty = r.stock[id]; });
      if (r.put.length) ev.putAdd = {};
      r.put.forEach(function (x) { var k = countKey(x[0], n.id); shelfAdd(x[0], n.id, x[1], x[1] < 0); ev.putAdd[k] = { add: x[1], drop: false }; });
      if (r.parts) { ev.topParts = {}; ev.topParts[n.id] = r.parts; var tr = S.shelf[countKey(FLOOR2, n.id)]; if (tr) tr.parts = fitParts(partsOps(topOf(n.id).kept, r.parts), Number(tr.qty) || 0); }
      if (Object.keys(r.picks).length) { ev.picks = r.picks; Object.keys(r.picks).forEach(function (k) { var p = k.split('|'); pickTick(p[0], p[1], r.picks[k]); }); }
    }
    e.undone = true; e.note = (e.note || '') + ' · UNDONE';
    if (S.undo && S.undo.id === e.id) S.undo = null;
    addLog(ev); save(); return true;
  }
  function viewLog() {
    var mgr = can('Manager');
    h('<div class="row" style="justify-content:space-between;align-items:center"><h2>Scan log</h2><button class="btn" id="csv">Export CSV</button></div>' +
      '<div class="row lg-bar"><input id="lgQ" type="search" placeholder="Search: name, size, box, IN, OUT…" value="' + esc(logView.q) + '" autocomplete="off"><button type="button" class="btn' + (logView.today ? ' primary' : '') + '" data-lgd="1">Today</button><button type="button" class="btn' + (logView.today ? '' : ' primary') + '" data-lgd="0">All</button></div>' +
      (mgr ? '<div class="small muted">Managers: tap <b>Undo</b> on a scan to put it back. A reason is needed.</div>' : '') + '<div id="lgList"></div>');
    var box = document.getElementById('lgList');
    function draw() {
      var words = logView.q.toLowerCase().split(/\s+/).filter(Boolean);
      var rows = S.log.filter(function (e) {
        if (logView.today && !isToday(e.t)) return false;
        if (!words.length) return true;
        var n = BY_ID[e.net], hay = [e.type, wname(e.who), e.who, e.wo, n ? netLabel(n) + ' ' + n.size.replace('x', ' ') : e.net, e.loc, e.note, e.list].join(' ').toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      }).slice(0, 300);
      box.innerHTML = rows.length ? '<div class="lg">' + rows.map(function (e) {
        var n = BY_ID[e.net], plan = mgr ? logUndoPlan(e) : null;
        var typ = { STAGE: 'p-mute', IN: 'p-ok', BOXADD: 'p-ok', OUT: 'p-warn', FBA: 'p-warn', RETURN: 'p-ok', DAMAGED: 'p-bad', COUNT: 'p-mute', BATCH: 'p-mute', UNDO: 'p-bad' }[e.type] || 'p-mute';
        return '<div class="lg-r' + (isUndone(e) ? ' undone' : '') + '" data-lg="' + esc(e.id) + '"><div class="lg-h"><span class="pill ' + typ + '">' + esc(e.type === 'BOXADD' ? 'IN' : e.type) + '</span><b>' + esc(n ? netLabel(n) : (e.net || e.wo || '')) + '</b>' + (e.qty != null ? ' · ' + esc(e.qty) : '') + (e.loc ? ' · <code>' + esc(e.loc) + '</code>' : '') +
          (plan && !plan.no ? '<button type="button" class="btn lg-u" data-lgu="' + esc(e.id) + '">Undo</button>' : plan && plan.no ? '<button type="button" class="btn lg-u" data-lgx="' + esc(e.id) + '">Undo</button>' : '') + '</div>' +
          '<div class="small muted">' + esc(fmtT(e.t)) + ' · ' + esc(wname(e.who)) + (e.note ? ' · ' + esc(e.note) : '') + '</div><div class="small" data-lgm="' + esc(e.id) + '"></div></div>';
      }).join('') + '</div>' : '<div class="note small">No scans' + (logView.today ? ' today' : '') + (words.length ? ' match "' + esc(logView.q) + '"' : '') + '.</div>';
      function find(id) { return S.log.filter(function (x) { return x.id === id; })[0]; }
      box.querySelectorAll('[data-lgx]').forEach(function (b) { b.onclick = function () { var e = find(b.dataset.lgx), p = logUndoPlan(e); box.querySelector('[data-lgm="' + b.dataset.lgx + '"]').textContent = 'Cannot undo: ' + (p && p.no || 'it changed since.'); }; });
      box.querySelectorAll('[data-lgu]').forEach(function (b) { b.onclick = function () {
        var e = find(b.dataset.lgu), msg = box.querySelector('[data-lgm="' + b.dataset.lgu + '"]'); if (!e) return;
        if (!sheetNew()) { msg.textContent = OLD_SHEET + 'fix it with a box change on the Rack map.'; return; }
        var plan = logUndoPlan(e), n = plan && plan.n;
        askSure(msg, { what: 'Undo <b>' + esc(undoWhat(e)) + '</b> by ' + esc(wname(e.who)) + ' (' + esc(fmtT(e.t)) + ')?' + (n ? ' ' + esc(netLabel(n)) + ' total: ' + onHand(n.id) + ' → ' + (onHand(n.id) + (plan.wo ? -1 : (plan.stock[n.id] || 0))) + '.' : ''),
          reasons: UNDO_REASONS.filter(function (r) { return r !== 'Other'; }), acts: [['go', 'Yes, undo', true]] }, function (k, reason) {
          if (logUndo(e, reason)) { toast('Undone. Reason saved: ' + reason + '.'); draw(); } else msg.textContent = 'Cannot undo: it changed since.';
        });
      }; });
    }
    var q = document.getElementById('lgQ'); q.oninput = function () { logView.q = q.value; draw(); };
    app.querySelectorAll('[data-lgd]').forEach(function (b) { b.onclick = function () { logView.today = b.dataset.lgd === '1'; viewLog(); }; });
    draw();
    document.getElementById('csv').onclick = function () {
      var rows = [['time', 'type', 'worker', 'batch', 'net', 'qty', 'box', 'note']].concat(S.log.map(function (e) { var n = BY_ID[e.net]; return [e.t, e.type, wname(e.who), e.wo || '', n ? netLabel(n) : (e.net || ''), e.qty, e.loc || '', e.note || '']; }));
      var csv = rows.map(function (r) { return r.map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'armorx-scan-log.csv'; a.click();
      toast('If nothing downloads, open the app from your computer instead of the preview.');
    };
  }

  // ---------- settings (admin) ----------
  // ---------- Feedback (owner 19 Dec 2026, Code.gs v26): anyone sends an idea or a problem; managers see all and set the status ----------
  var fbView = { kind: 'Idea', list: null, all: false, err: '', st: 'Open', max: 30, page: '' };
  var FB_STATES = ['New', 'Planned', 'Done', 'Not doing'];
  function fbLoad() {
    if (!sheetOn()) { fbView.list = (S.fbLocal || []).slice().reverse(); fbView.all = can('Manager'); return Promise.resolve(); }
    if ((S.sheetV || 0) < USE_V) { fbView.list = []; fbView.err = 'Feedback needs the Google Sheet script version ' + USE_V + '.'; return Promise.resolve(); }
    return fetch(sheetUrl() + '?fb=1&t=' + encodeURIComponent(S.auth.t)).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) { fbView.err = d.error || 'Could not read feedback.'; fbView.list = []; return; }
      fbView.err = ''; fbView.list = d.list || []; fbView.all = !!d.all;
    }).catch(function () { fbView.err = 'No internet: the list shows when you are back online. Sending still works.'; fbView.list = fbView.list || []; });
  }
  function viewFeedback() {
    if (!fbView.page) fbView.page = lastFbPage || 'scan';
    var mgr = can('Manager'), L = fbView.list, kinds = [['Idea', 'Idea'], ['Problem', 'Problem'], ['Question', 'Question'], ['Other', 'Other']];
    var pages = Object.keys(NAV_NAME).filter(function (k) { return k !== 'feedback' && k !== 'usage' && navOk(k); });
    var shown = L ? L.filter(function (x) { return !mgr || fbView.st === 'All' || (fbView.st === 'Open' ? x.status === 'New' || x.status === 'Planned' : x.status === fbView.st); }) : [];
    h('<h2>Feedback ' + tipBtn('FEEDBACK') + '</h2>' +
      '<div class="card fb-look"><h3>Old look or new look?</h3><div class="small muted">Turn the new look on or off in <a href="#help">Help</a>. Which one is easier for your work, and why?</div>' +
      '<div class="seg" role="tablist" id="fbLook">' + ['Old', 'New'].map(function (k) { return '<button type="button" class="seg-b' + (fbView.look === k ? ' on' : '') + '" data-lk="' + k + '">' + k + ' look</button>'; }).join('') + '</div>' +
      '<label class="f">Why<textarea id="fbLookT" rows="2" maxlength="2000" placeholder="e.g. the new IN steps are quicker"></textarea></label>' +
      '<div class="row"><button type="button" class="btn primary" id="fbLookS">Send</button></div><div class="small" id="fbLookM"></div></div>' +
      '<div class="card fb-form"><h3>Tell us what to make better</h3>' +
      '<div class="seg" role="tablist" id="fbKind">' + kinds.map(function (k) { return '<button type="button" class="seg-b' + (fbView.kind === k[0] ? ' on' : '') + '" data-k="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
      '<label class="f">Which page<select id="fbPage">' + pages.map(function (k) { return '<option value="' + k + '"' + (k === fbView.page ? ' selected' : '') + '>' + esc(NAV_NAME[k]) + '</option>'; }).join('') + '<option value="other">Something else</option></select></label>' +
      '<label class="f">What happened, or what would help<textarea id="fbText" rows="3" maxlength="2000" placeholder="e.g. the size buttons are too small on my phone"></textarea></label>' +
      '<div class="row"><button type="button" class="btn primary" id="fbSend">Send</button><span class="small muted">Saved on this phone first, sent when online.</span></div><div class="small" id="fbMsg"></div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:center"><h3>' + (mgr ? 'Everyone\'s feedback' : 'What you sent') + '</h3>' +
      (mgr ? '<div class="seg" role="tablist" id="fbSt">' + ['Open', 'New', 'Planned', 'Done', 'Not doing', 'All'].map(function (x) { return '<button type="button" class="seg-b' + (fbView.st === x ? ' on' : '') + '" data-s="' + x + '">' + x + '</button>'; }).join('') + '</div>' : '') + '</div>' +
      (fbView.err ? '<div class="small warn">' + esc(fbView.err) + '</div>' : '') +
      (!L ? '<div class="small muted">Loading…</div>' : !shown.length ? '<div class="small muted">Nothing here yet.</div>' :
        '<div class="fb-list">' + shown.slice(0, fbView.max).map(function (x) {
          return '<div class="fb-item"><div class="fb-top"><b>' + esc(x.kind) + '</b> · ' + esc(x.page === 'look' ? 'Old or new look' : NAV_NAME[x.page] || x.page || '') + ' · <span class="small muted">' + esc(fmtT(x.t)) + (mgr ? ' · ' + esc(wname(x.who)) : '') + '</span>' +
            (mgr ? '<select class="fb-st" data-id="' + esc(x.id) + '">' + FB_STATES.map(function (st) { return '<option' + (st === x.status ? ' selected' : '') + '>' + st + '</option>'; }).join('') + '</select>' : '<span class="fb-pill">' + esc(x.status) + '</span>') + '</div>' +
            '<div class="fb-text">' + esc(x.text) + '</div>' + (x.reply ? '<div class="small"><b>Reply:</b> ' + esc(x.reply) + '</div>' : '') +
            (mgr ? '<div class="row fb-rep"><input class="fb-r" data-id="' + esc(x.id) + '" maxlength="500" placeholder="Reply (optional)" value="' + esc(x.reply || '') + '"><button type="button" class="btn" data-rep="' + esc(x.id) + '">Save reply</button></div>' : '') + '</div>';
        }).join('') + '</div>' + (shown.length > fbView.max ? '<button type="button" class="btn" id="fbMore">Show ' + Math.min(30, shown.length - fbView.max) + ' more</button>' : '')) + '</div>');
    document.getElementById('fbKind').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; fbView.kind = b.dataset.k; this.querySelectorAll('.seg-b').forEach(function (x) { x.classList.toggle('on', x === b); }); };
    document.getElementById('fbPage').onchange = function () { fbView.page = this.value; };
    document.getElementById('fbLook').onclick = function (e) { var b = e.target.closest('[data-lk]'); if (!b) return; fbView.look = b.dataset.lk; this.querySelectorAll('.seg-b').forEach(function (x) { x.classList.toggle('on', x === b); }); };
    document.getElementById('fbLookS').onclick = function () { // saved as Other feedback on the page "look" (no new sheet column): "New look: why"
      var m = document.getElementById('fbLookM'), w = document.getElementById('fbLookT').value.trim();
      if (!fbView.look) { m.textContent = 'Tap Old look or New look first.'; return; }
      fbSendEv('Other', 'look', fbView.look + ' look' + (newLook() ? ' (using the new look)' : ' (using the old look)') + ': ' + (w || 'no reason given'), m);
    };
    function fbSendEv(kind, page, t, msg) {
      var ev = { id: newId(), t: now(), type: 'FEEDBACK', kind: kind, page: page, text: t, app: APP_V };
      if (sheetOn()) { if ((S.sheetV || 0) < USE_V) { msg.textContent = 'Feedback needs the Google Sheet script version ' + USE_V + '.'; return; } queue(ev); }
      else { S.fbLocal = S.fbLocal || []; S.fbLocal.push({ id: ev.id, t: ev.t, who: S.auth.id, page: ev.page, kind: ev.kind, text: t, status: 'New', reply: '' }); save(); }
      use('act:FEEDBACK');
      (L || []).unshift({ id: ev.id, t: ev.t, who: S.auth.id, page: ev.page, kind: ev.kind, text: t, status: 'New', reply: '' }); if (!L) fbView.list = (S.fbLocal || []).slice().reverse();
      fbView.look = ''; toast('Thank you. Feedback sent.'); viewFeedback();
    }
    document.getElementById('fbSend').onclick = function () {
      var t = document.getElementById('fbText').value.trim(), msg = document.getElementById('fbMsg');
      if (t.length < 3) { msg.textContent = 'Type a few words first.'; return; }
      var ev = { id: newId(), t: now(), type: 'FEEDBACK', kind: fbView.kind, page: fbView.page, text: t, app: APP_V };
      if (sheetOn()) { if ((S.sheetV || 0) < USE_V) { msg.textContent = 'Feedback needs the Google Sheet script version ' + USE_V + '.'; return; } queue(ev); }
      else { S.fbLocal = S.fbLocal || []; S.fbLocal.push({ id: ev.id, t: ev.t, who: S.auth.id, page: ev.page, kind: ev.kind, text: t, status: 'New', reply: '' }); save(); }
      use('act:FEEDBACK');
      document.getElementById('fbText').value = '';
      (L || []).unshift({ id: ev.id, t: ev.t, who: S.auth.id, page: ev.page, kind: ev.kind, text: t, status: 'New', reply: '' }); if (!L) fbView.list = (S.fbLocal || []).slice().reverse();
      toast('Thank you. Feedback sent.'); viewFeedback();
    };
    var st = document.getElementById('fbSt'); if (st) st.onclick = function (e) { var b = e.target.closest('[data-s]'); if (!b) return; fbView.st = b.dataset.s; fbView.max = 30; viewFeedback(); };
    var mo = document.getElementById('fbMore'); if (mo) mo.onclick = function () { fbView.max += 30; viewFeedback(); };
    function setSt(id, status, reply) {
      var x = (fbView.list || []).filter(function (y) { return y.id === id; })[0]; if (!x) return;
      if (status) x.status = status; if (reply != null) x.reply = reply;
      if (!sheetOn()) { (S.fbLocal || []).forEach(function (y) { if (y.id === id) { y.status = x.status; y.reply = x.reply; } }); save(); toast('Saved'); viewFeedback(); return; }
      sheetCall({ action: 'fbstatus', id: id, status: x.status, reply: x.reply }).then(function (d) { toast(d.ok ? 'Saved' : (d.error || 'Not saved')); if (d.ok) { S.fbNew = (fbView.list || []).filter(function (y) { return y.status === 'New'; }).length; viewFeedback(); } }).catch(function () { toast('No internet. Try again.'); });
    }
    app.querySelectorAll('.fb-st').forEach(function (sel) { sel.onchange = function () { setSt(sel.dataset.id, sel.value); }; });
    app.querySelectorAll('[data-rep]').forEach(function (b) { b.onclick = function () { var i = app.querySelector('.fb-r[data-id="' + b.dataset.rep + '"]'); setSt(b.dataset.rep, null, i ? i.value.trim() : ''); }; });
    if (!L) fbLoad().then(function () { if (lastPage === 'feedback' && !userBusy()) viewFeedback(); });
  }
  var lastFbPage = '';

  // ---------- How the app is used (owner 19 Dec 2026, Code.gs v26): Owner and admins ----------
  var useView = { days: 7, data: null, err: '' };
  var USE_ACT = { LOOK: 'Switched to the look:', IN: 'IN', BOXADD: 'IN (put away)', OUT: 'OUT', MOVE: 'IN from the top', BOXCOUNT: 'Box recount', COUNT: 'Count', BOXQTY: 'Box number changed', UNDO: 'Undo', PICKLIST: 'Pick list Final', PICKED: 'Picked', PICKDONE: 'Picking done', FEEDBACK: 'Feedback sent', WOSTEP: 'Work order step' };
  function useName(w) {
    if (/^look:/.test(w)) return w.slice(5) === 'new' ? 'New look' : 'Old look';
    var m = /^(page|act|no):(.*)$/.exec(w); if (!m) return w;
    if (m[1] === 'page') return NAV_NAME[m[2]] || m[2];
    var p = m[2].split(' '), t = p.shift(); return (USE_ACT[t] || t) + (p.length ? ' ' + p.join(' ') : '');
  }
  function viewUsage() {
    var d = useView.data;
    function bars(rows) { var mx = rows.reduce(function (a, r) { return Math.max(a, r[1]); }, 1); return rows.length ? '<div class="ub">' + rows.slice(0, 25).map(function (r) { return '<div class="ub-r"><span class="ub-l">' + esc(r[0]) + '</span><span class="ub-b"><i style="width:' + Math.max(2, Math.round(r[1] / mx * 100)) + '%"></i></span><b>' + r[1] + '</b></div>'; }).join('') + '</div>' + (rows.length > 25 ? '<div class="small muted">and ' + (rows.length - 25) + ' more</div>' : '') : '<div class="small muted">Nothing yet.</div>'; }
    function sum(kind, by) { var o = {}; (d ? d.list : []).forEach(function (x) { if (x.what.indexOf(kind + ':') !== 0) return; var k = by ? by(x) : useName(x.what); o[k] = (o[k] || 0) + x.n; }); return Object.keys(o).map(function (k) { return [k, o[k]]; }).sort(function (a, b) { return b[1] - a[1]; }); }
    h('<h2>How the app is used ' + tipBtn('USAGE') + '</h2>' +
      '<div class="card"><div class="row" style="align-items:center"><b>Last</b><div class="seg" role="tablist" id="uDays">' + [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']].map(function (x) { return '<button type="button" class="seg-b' + (useView.days === x[0] ? ' on' : '') + '" data-d="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="small muted">Counted on each phone and sent every few minutes: pages opened, main actions and scans that were refused. Nothing people type is kept here.</div>' + (useView.err ? '<div class="small warn">' + esc(useView.err) + '</div>' : '') + '</div>' +
      (!d ? '<div class="card small muted">Loading…</div>' :
        '<div class="u-grid"><div class="card"><h3>Pages opened</h3>' + bars(sum('page')) + '</div><div class="card"><h3>Actions</h3>' + bars(sum('act')) + '</div>' +
        '<div class="card"><h3>Refused</h3>' + bars(sum('no')) + '</div><div class="card"><h3>Actions per person</h3>' + bars(sum('act', function (x) { return wname(x.who) + ' (' + x.who + ')'; })) + '</div>' +
        '<div class="card"><h3>Old or new look (times used)</h3>' + bars(sum('look')) + '<div class="small muted">Per person:</div>' + bars(sum('look', function (x) { return wname(x.who) + ' · ' + x.what.slice(5) + ' look'; })) + '</div>' +
        '<div class="card"><h3>Actions per day</h3>' + bars(sum('act', function (x) { return x.day; }).sort(function (a, b) { return a[0] < b[0] ? 1 : -1; })) + '</div></div>'));
    document.getElementById('uDays').onclick = function (e) { var b = e.target.closest('[data-d]'); if (!b) return; useView.days = Number(b.dataset.d); useView.data = null; viewUsage(); };
    if (!d) useLoad().then(function () { if (lastPage === 'usage') viewUsage(); });
  }
  function useLoad() {
    useSend(true);
    if (!sheetOn()) { var u = S.use || { c: {} }; useView.data = { list: Object.keys(u.c).map(function (k) { return { day: u.day, who: S.auth.id, what: k, n: u.c[k] }; }) }; useView.err = 'Demo: only this device, since the last send.'; return Promise.resolve(); }
    if ((S.sheetV || 0) < USE_V) { useView.data = { list: [] }; useView.err = 'Needs the Google Sheet script version ' + USE_V + '.'; return Promise.resolve(); }
    var since = useDay(), days = useView.days;
    if (days > 1) { var t = new Date(Date.now() - (days - 1) * 86400000); since = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
    return fetch(sheetUrl() + '?usage=' + days + '&t=' + encodeURIComponent(S.auth.t)).then(function (r) { return r.json(); }).then(function (x) {
      if (!x.ok) { useView.err = x.error || 'Could not read.'; useView.data = { list: [] }; return; }
      useView.err = ''; useView.data = { list: (x.list || []).filter(function (y) { return y.day >= since; }) };
    }).catch(function () { useView.err = 'No internet.'; useView.data = { list: [] }; });
  }

  function viewSettings() {
    h('<h2>Settings</h2>' +
      '<div class="card"><h3>Google Sheet (shared data)</h3><div class="small muted">Every scan is saved in the ArmorX Google Sheet. People, levels and PINs are on the <a href="#people">People</a> page. Setup steps are in <code>google-sheet/SETUP.md</code>.</div>' +
      '<form id="gsForm" class="row" style="align-items:flex-end"><label class="f" style="flex:1 1 360px">Web app link (ends with /exec)<input id="gsUrl" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(S.settings.sheetUrl || ARMORX_SHEET.url) + '"></label>' +
      '<label class="f">This device<input id="gsStation" placeholder="e.g. Stitching PC" value="' + esc(S.settings.station || '') + '"></label>' +
      '<button class="btn primary">Save</button></form><div class="small" id="gsMsg">' + esc(syncText()) + '</div></div>' +
      '<div class="card"><h3>Data on this device</h3><div class="small muted">The Google Sheet is the master copy. A backup file is a copy of what this device has.</div><div class="row"><button class="btn" id="bk">Download backup</button></div></div>' +
      (can('Owner') ? '<div class="card" id="winCard"><h3>Window racks <span class="small muted">(owner only)</span> ' + tipBtn('WINSWITCH') + '</h3><div class="small">Who sees window and exhaust nets (racks E-N and inside O, P, Q) in IN, OUT, Stock, Rack map and labels. Off: only you, to try it first.</div>' +
        '<div class="seg" role="tablist" id="winSeg">' + ['Off', 'Managers', 'Everyone'].map(function (m) { return '<button type="button" class="seg-b' + ((S.win || 'Off') === m ? ' on' : '') + '" data-win="' + m + '">' + m + '</button>'; }).join('') + '</div><div class="small" id="winMsg"></div></div>' : '') +
      (can('Owner') ? '<div class="card" id="resetCard"><h3>Reset inventory to zero <span class="small muted">(owner only)</span></h3><div class="small">Sets every net to 0 and clears box records (empty / has nets), box recounts waiting for Apply and box numbers. ' +
        'A snapshot of all of it is saved first (Snapshots tab of the Google Sheet). The scan log and production batches are kept, with a "Reset" line, so history is never lost. ' +
        'Scans made before the reset on a phone that was offline are not saved, and older scans cannot be undone.</div>' +
        '<div class="row" style="align-items:flex-end"><label class="f">Why (optional)<input id="rsWhy" maxlength="60" placeholder="e.g. testing, opening count"></label><label class="f">Type RESET to confirm<input id="rsTxt" autocomplete="off" autocapitalize="characters"></label>' +
        '<button class="btn danger" id="rsGo">Reset to zero</button></div><div class="small" id="rsMsg"></div></div>' : '') +
      (can('Admin') && sheetOn() ? '<div class="card" id="snapCard"><h3>Snapshots and restore <span class="small muted">(admin)</span></h3><div class="small">The Google Sheet saves a copy of the inventory (stock, box numbers, box records, waiting counts) every evening, kept for ' + 30 + ' days, and before every reset or restore. ' +
        'Restore puts the inventory back to a copy. A copy of how it is now is saved first, and the scan log is kept.</div>' +
        ((S.snaps || []).length ? '<div class="row" style="align-items:flex-end"><label class="f">Copy<select id="snSel">' + S.snaps.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.id) + ' · ' + esc(fmtT(x.t)) + ' · ' + x.rows + ' rows</option>'; }).join('') + '</select></label><button class="btn" id="snPrev">Preview</button></div>'
          : '<div class="small muted">No copies yet' + ((S.sheetV || 0) < BOXQTY_V ? ' (needs the Google Sheet script version ' + BOXQTY_V + ')' : '') + '.</div>') + '<div class="small" id="snMsg"></div><div id="snOut"></div></div>' : ''));
    document.getElementById('gsForm').onsubmit = function (e) {
      e.preventDefault();
      var u = document.getElementById('gsUrl').value.trim();
      S.settings.station = document.getElementById('gsStation').value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(u)) { document.getElementById('gsMsg').textContent = 'The link should start with https://script.google.com/macros/s/ and end with /exec.'; return; }
      S.settings.sheetUrl = u; save(); document.getElementById('gsMsg').textContent = 'Saved. Checking the sheet…';
      pull().then(function () { var m = document.getElementById('gsMsg'); if (m) m.textContent = syncText(); });
    };
    var sp = document.getElementById('snPrev'); if (sp) sp.onclick = function () { snapPreview(document.getElementById('snSel').value); };
    var ws = document.getElementById('winSeg');
    if (ws) ws.onclick = function (e) {
      var b = e.target.closest('[data-win]'), msg = document.getElementById('winMsg'); if (!b) return;
      if (!sheetOn()) { S.win = b.dataset.win; save(); viewSettings(); return; }
      if ((S.sheetV || 0) < USE_V) { msg.textContent = 'Needs the Google Sheet script version ' + USE_V + '.'; return; }
      msg.textContent = 'Saving…';
      sheetCall({ action: 'winracks', mode: b.dataset.win }).then(function (d) {
        if (!d.ok) { msg.textContent = d.error || 'Not saved.'; return; }
        S.win = d.win; save(); viewSettings(); toast('Window racks: ' + d.win);
      }).catch(function () { msg.textContent = 'No internet. Try again.'; });
    };
    var rs = document.getElementById('rsGo'); if (rs) rs.onclick = function () { resetAll(document.getElementById('rsTxt').value, document.getElementById('rsWhy').value.trim(), document.getElementById('rsMsg')); };
    document.getElementById('bk').onclick = function () { var a = document.createElement('a'); var c = clone(S); delete c.auth; a.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 1)], { type: 'application/json' })); a.download = 'armorx-inventory-backup.json'; a.click(); };
  }

  // Owner only (Code.gs checks it too): every net to 0, box records, waiting counts and put aways cleared. Snapshot first (in the sheet).
  var RESET_V = 7;
  function resetAll(typed, why, msg) {
    if (!can('Owner')) { msg.textContent = 'Only the owner can reset the inventory.'; return; }
    if (String(typed).trim().toUpperCase() !== 'RESET') { msg.textContent = 'Type RESET in the box to confirm.'; return; }
    if (sheetOn() && (S.sheetV || 0) < RESET_V) { msg.textContent = 'The Google Sheet script is older than version ' + RESET_V + '. Paste the new google-sheet/Code.gs and deploy a new version first.'; return; }
    var total = NETS.reduce(function (a, n) { return a + onHand(n.id); }, 0);
    S.stock = {}; S.boxes = {}; S.counts = {}; S.shelf = {}; S.undo = null; S.lastUpload = null;
    var ev = addLog({ type: 'RESET', who: sess.emp || S.auth.id, reason: why, note: 'Inventory reset to zero (was ' + total + ' nets)' + (why ? ' · reason: ' + why : '') });
    S.resetAt = ev.t; save();
    msg.textContent = 'Done. Every net is 0 now (it was ' + total + ' nets in total). A snapshot is saved in the Snapshots tab.';
    document.getElementById('rsTxt').value = '';
    toast('Inventory reset to zero.');
  }

  // Restore (admin): preview what a copy holds, then put the inventory back to it. Code.gs saves a copy of now first.
  function snapPreview(id) {
    var msg = document.getElementById('snMsg'), out = document.getElementById('snOut'); msg.textContent = 'Loading ' + id + '…'; out.innerHTML = '';
    fetch(sheetUrl() + '?t=' + encodeURIComponent(S.auth.t) + '&snap=' + encodeURIComponent(id)).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) { msg.textContent = d.error || 'Could not load the copy.'; return; }
      var diff = NETS.filter(function (n) { return (d.stock[n.id] || 0) !== onHand(n.id); });
      var tNow = NETS.reduce(function (a, n) { return a + onHand(n.id); }, 0), tThen = NETS.reduce(function (a, n) { return a + (d.stock[n.id] || 0); }, 0);
      msg.innerHTML = '<b>' + esc(id) + '</b>: ' + tThen + ' nets in total (now ' + tNow + '), ' + diff.length + ' nets with a different total, ' + d.shelf.length + ' box numbers, ' + d.boxes + ' box records, ' + d.counts + ' waiting counts.';
      out.innerHTML = (diff.length ? '<div class="tablewrap"><table><thead><tr><th>Net</th><th>Now</th><th>In the copy</th></tr></thead><tbody>' + diff.slice(0, 80).map(function (n) { return '<tr><td><span class="sw sw-' + n.color + '"></span>' + esc(netLabel(n)) + '</td><td>' + onHand(n.id) + '</td><td><b>' + (d.stock[n.id] || 0) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' + (diff.length > 80 ? '<div class="small muted">and ' + (diff.length - 80) + ' more</div>' : '') : '') +
        '<div class="row" style="align-items:flex-end"><label class="f">Type RESTORE to confirm<input id="snTxt" autocomplete="off" autocapitalize="characters"></label><button class="btn danger" id="snGo">Restore this copy</button></div>';
      document.getElementById('snGo').onclick = function () {
        if (document.getElementById('snTxt').value.trim().toUpperCase() !== 'RESTORE') { msg.textContent = 'Type RESTORE in the box to confirm.'; return; }
        S.stock = clone(d.stock); S.shelf = {}; d.shelf.forEach(function (c) { S.shelf[countKey(c.box, c.net)] = { box: c.box, net: c.net, qty: c.qty }; }); S.undo = null; S.lastUpload = null;
        var ev = addLog({ type: 'RESTORE', who: sess.emp || S.auth.id, snap: id, note: 'Inventory restored from ' + id + ' (was ' + tNow + ' nets, now ' + tThen + ')' });
        S.resetAt = ev.t; save(); out.innerHTML = ''; msg.textContent = 'Restored from ' + id + '. Box records and counts come back with the next sync.';
        toast('Inventory restored from ' + id + '.');
      };
    }).catch(function () { msg.textContent = 'Could not reach the Google Sheet.'; });
  }

  // ---------- people (admin): who can sign in, their level, PIN ----------
  var LEVEL_HELP = { Worker: 'IN, OUT, pick, undo own scan', Manager: '+ box recount, dashboard, stock, counts, pick list Final, work orders, labels, scan log', Admin: '+ people, PINs, settings', Owner: '+ reset inventory to zero; only the owner can give or change the Owner level' };
  function viewPeople() {
    h('<h2>People</h2><div class="card"><div class="small muted">Everyone signs in with their employee number and their own 4-digit PIN. ' +
      'Levels: <b>Worker</b> ' + esc(LEVEL_HELP.Worker) + '. <b>Manager</b> ' + esc(LEVEL_HELP.Manager) + '. <b>Admin</b> ' + esc(LEVEL_HELP.Admin) + '. <b>Owner</b> ' + esc(LEVEL_HELP.Owner) + '. ' +
      'Someone left? Untick <b>Active</b>: they are signed out on every phone at once. A new PIN also signs that person out everywhere. ' +
      'You can do the same in the Workers tab of the Google Sheet (type the PIN in the New PIN column).</div>' +
      '<div class="tablewrap"><table><thead><tr><th>Badge</th><th>Name</th><th>Main step</th><th>Level</th><th>Active</th><th>PIN</th><th>Last sign-in</th></tr></thead><tbody id="pt"></tbody></table></div><div class="small" id="pMsg"></div></div>' +
      '<div class="card"><h3>Add a person</h3><form id="pAdd" class="row" style="align-items:flex-end"><label class="f">Employee number<input id="paId" placeholder="EMP-79" required></label><label class="f">Name<input id="paName" required></label>' +
      '<label class="f">Main step<input id="paRole" placeholder="e.g. Stitching"></label><label class="f">Level<select id="paLvl"><option>Worker</option><option>Manager</option><option>Admin</option></select></label>' +
      '<label class="f">PIN (4 digits)<input id="paPin" inputmode="numeric" pattern="\\d{4}" maxlength="4" required></label><button class="btn primary">Add</button></form></div>');
    var msg = document.getElementById('pMsg');
    function draw() {
      var list = S.workers.slice().sort(function (a, b) { return (parseInt(String(a.id).slice(4), 10) || 0) - (parseInt(String(b.id).slice(4), 10) || 0); });
      document.getElementById('pt').innerHTML = list.map(function (w) {
        var id = esc(w.id);
        return '<tr' + (w.active === false ? ' class="muted"' : '') + '><td><code>' + id + '</code></td>' +
          '<td><input class="pin-in" data-id="' + id + '" data-f="name" value="' + esc(w.name) + '"></td>' +
          '<td><input class="pin-in" data-id="' + id + '" data-f="role" value="' + esc(w.role || '') + '"></td>' +
          '<td><select data-id="' + id + '" data-f="level">' + (can('Owner') || w.level === 'Owner' ? ['Worker', 'Manager', 'Admin', 'Owner'] : ['Worker', 'Manager', 'Admin']).map(function (l) { return '<option' + (w.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></td>' +
          '<td><input type="checkbox" data-id="' + id + '" data-f="active"' + (w.active === false ? '' : ' checked') + ' aria-label="Active"></td>' +
          '<td>' + (w.locked ? '<b>Locked</b> <button class="btn" data-unlock="' + id + '">Unlock</button> ' : '') + (w.pin ? 'set' : '<b>not set</b>') + ' <button class="btn" data-pin="' + id + '">New PIN</button></td>' +
          '<td class="muted small">' + (w.last ? fmtT(w.last) : 'never') + '</td></tr>';
      }).join('');
      app.querySelectorAll('#pt [data-f]').forEach(function (x) { x.onchange = function () {
        var o = { id: x.dataset.id }; o[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value.trim(); send(o);
      }; });
      app.querySelectorAll('[data-unlock]').forEach(function (x) { x.onclick = function () { send({ id: x.dataset.unlock, unlock: true }); }; });
      app.querySelectorAll('[data-pin]').forEach(function (x) { x.onclick = function () {
        var td = x.parentNode; td.innerHTML = '<input class="pin-in" inputmode="numeric" maxlength="4" placeholder="4 digits" style="width:6em"> <button class="btn primary">Save</button>';
        var inp = td.querySelector('input'); inp.focus();
        td.querySelector('button').onclick = function () { if (!/^\d{4}$/.test(inp.value)) { toast('PIN must be 4 digits.'); return; } send({ id: x.dataset.pin, pin: inp.value }); };
      }; });
    }
    function send(person, done) {
      msg.textContent = 'Saving…';
      sheetCall({ action: 'admin', person: person }).then(function (d) {
        if (!d.ok) { msg.textContent = d.error || 'Not saved.'; toast(d.error || 'Not saved.'); pull().then(draw); return; }
        msg.textContent = 'Saved.'; toast('Saved.'); if (done) done(); pull().then(draw);
      }).catch(function () { msg.textContent = 'No internet: not saved. Try again.'; });
    }
    draw();
    if (sheetOn()) pull().then(function (c) { if (c && location.hash === '#people' && !userBusy()) draw(); }); // never wipe a PIN or name being typed
    document.getElementById('pAdd').onsubmit = function (e) {
      e.preventDefault();
      var pin = document.getElementById('paPin').value;
      if (!/^\d{4}$/.test(pin)) { toast('PIN must be 4 digits.'); return; }
      send({ id: document.getElementById('paId').value.trim(), name: document.getElementById('paName').value.trim(), role: document.getElementById('paRole').value.trim(), level: document.getElementById('paLvl').value, pin: pin },
        function () { document.getElementById('pAdd').reset(); });
    };
  }

  // ---------- sign-in ----------
  function signedIn() { return !!(S.auth && S.auth.t && Number(S.auth.exp) > Date.now()); }
  var RANK = { Worker: 0, Manager: 1, Admin: 2, Owner: 3 }; // Owner = everything an admin can do, plus reset to zero
  function can(need) { return signedIn() && (RANK[S.auth.level] || 0) >= (RANK[need] || 0); }
  function sheetUrl() { return (S.settings && S.settings.sheetUrl) || ARMORX_SHEET.url; }
  function sheetCall(body) {
    body.t = S.auth ? S.auth.t : '';
    return fetch(sheetUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function login(badge, pin) { // resolves with { ok, error } and signs this device in on success
    return fetch(sheetUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'login', badge: badge, pin: pin }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) return { ok: false, error: /access key/i.test(d.error || '') ? 'The Google Sheet script is an older version. Ask the admin to paste the new google-sheet/Code.gs and deploy a new version.' : (d.error || 'Could not sign in.') };
        var url = sheetUrl();
        if (S.demo || !sheetOn()) { var keep = S.settings || {}, q = S.queue; S = blank(); S.workers = []; S.settings = keep; S.queue = q || []; }
        S.settings.sheetUrl = url; delete S.settings.sheetKey; S.demo = false;
        if (!S.settings.station) S.settings.station = TOUCH ? 'Phone' : 'Computer';
        S.auth = { t: d.token, exp: d.exp, id: d.me.id, name: d.me.name, level: d.me.level };
        if (!worker(d.me.id)) S.workers.push({ id: d.me.id, name: d.me.name, role: '' });
        S.settings.me = d.me.id; sess.emp = d.me.id; sess.mode = null; sess.await = null; S.undo = null;
        save();
        return pull().then(function () { return { ok: true }; });
      })
      .catch(function () { return { ok: false, error: 'No internet. Connect to Wi-Fi or mobile data and try again.' }; });
  }
  function signOut(why) {
    if (window.ArmorXCam) window.ArmorXCam.close();
    S.auth = null; S.settings.me = null; sess.emp = null; sess.mode = null; sess.await = null; S.undo = null; save();
    if (location.hash !== '#signin') history.replaceState(null, '', location.pathname + location.search + '#signin');
    route(); if (why) setTimeout(function () { var m = document.getElementById('siMsg'); if (m) m.textContent = why; }, 0);
  }
  function viewSignIn() {
    h('<div class="signin card"><h2>Sign in</h2><div class="small muted">ArmorX Inventory is for MB Ventures staff only.</div>' +
      '<form id="siForm" class="signin-f"><label class="f">Employee number<input id="siId" autocomplete="username" autocapitalize="characters" spellcheck="false" placeholder="EMP-78 or 78" required></label>' +
      '<button type="button" class="btn" id="siCam">Scan my badge</button>' +
      '<label class="f">PIN<input id="siPin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="4" pattern="\\d{4}" placeholder="4 digits" required></label>' +
      '<button class="btn primary" id="siGo">Sign in</button><div class="small" id="siMsg" role="status"></div></form>' +
      '<div class="small muted">This phone stays signed in for 30 days. No PIN yet, or locked out? Ask your manager.</div></div>');
    var id = document.getElementById('siId'), pin = document.getElementById('siPin'), m = document.getElementById('siMsg');
    if (S.settings && S.settings.lastBadge) { id.value = S.settings.lastBadge; pin.focus(); } else id.focus();
    id.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); pin.focus(); } }); // USB scanner types the badge and presses Enter
    document.getElementById('siCam').onclick = function () { if (window.ArmorXCam) window.ArmorXCam.open(function (code) { if (/^EMP-\d+$/.test(code)) { id.value = code; window.ArmorXCam.close(); pin.focus(); } }); };
    document.getElementById('siForm').onsubmit = function (e) {
      e.preventDefault();
      if (!/^\d{4}$/.test(pin.value)) { m.textContent = 'The PIN is 4 digits.'; return; }
      var go = document.getElementById('siGo'); go.disabled = true; m.textContent = 'Checking…';
      login(id.value.trim(), pin.value).then(function (r) {
        go.disabled = false; pin.value = '';
        if (!r.ok) { m.textContent = r.error; pin.focus(); return; }
        S.settings.lastBadge = S.auth.id; save();
        toast('Hello ' + S.auth.name + '.');
        location.hash = TOUCH || !can('Manager') ? '#scan' : '#dashboard'; route();
      });
    };
  }
  function askSwitch(w) { // shared phone: another person scans their badge and types their own PIN
    var adj = document.getElementById('adjust'); if (!adj) return;
    if (!sheetOn()) { fb('Sign out first, then sign in as ' + esc(w.name) + '.', 'bad'); return; }
    if (window.ArmorXCam) window.ArmorXCam.close();
    fb('<b>' + esc(w.name) + '</b>, type your PIN to scan as you.', 'warn');
    adj.innerHTML = '<div class="qtyrow"><input id="swPin" type="password" inputmode="numeric" maxlength="4" placeholder="PIN" class="pin-in" style="width:7em;font-size:1.2rem"><button type="button" class="btn primary" id="swOk">Switch</button><button type="button" class="btn" id="swNo">Cancel</button></div>';
    var p = document.getElementById('swPin'); p.focus();
    function go(e) {
      if (e) e.stopPropagation();
      if (!/^\d{4}$/.test(p.value)) { toast('The PIN is 4 digits.'); return; }
      fb('Checking…', 'ok');
      login(w.id, p.value).then(function (r) { adj.innerHTML = ''; if (!r.ok) { fb(esc(r.error), 'bad'); return; } route(); fb('Hello ' + esc(S.auth.name) + '.', 'ok'); });
    }
    document.getElementById('swOk').onclick = go; p.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    p.onclick = function (e) { e.stopPropagation(); };
    document.getElementById('swNo').onclick = function (e) { e.stopPropagation(); adj.innerHTML = ''; fb('Still scanning as ' + esc(wname(sess.emp)) + '.', 'ok'); };
  }

  // ---------- Google Sheet sync ----------
  var syncState = { at: null, err: null, busy: false };
  function sheetOn() { return !!(S && S.settings && S.settings.sheetUrl); }
  // Window racks switch (owner, Settings, Code.gs v26): Off / Managers / Everyone. With no sheet (test mode) windows show.
  function winOn() { if (!sheetOn()) return true; var w = S.win || 'Off'; return can('Owner') || w === 'Everyone' || (w === 'Managers' && can('Manager')); } // Off: only the owner tries it
  function syncText() {
    if (!sheetOn()) return 'Not connected. Data stays in this browser.';
    var waiting = (S.queue || []).length;
    if (syncState.err) return 'Sheet not reachable (' + syncState.err + '). ' + waiting + ' scans waiting, they will be sent automatically.';
    return 'Connected. ' + (waiting ? waiting + ' scans waiting to send. ' : 'All scans saved. ') + (syncState.at ? 'Last update ' + new Date(syncState.at).toLocaleTimeString() + '.' : '');
  }
  function paintSync() {
    var pill = document.getElementById('demoPill'); if (!pill) return;
    if (!signedIn()) { pill.hidden = true; return; }
    if (sheetOn()) { pill.hidden = false; var w = (S.queue || []).length; pill.textContent = syncState.err ? 'SHEET OFFLINE · ' + w + ' waiting' : (w ? 'SAVING · ' + w + ' waiting' : 'SHEET · synced'); pill.style.background = syncState.err ? 'var(--bad)' : ''; pill.style.color = syncState.err ? '#fff' : ''; }
    else { pill.hidden = !S.demo; pill.textContent = 'DEMO · data stays in this browser'; pill.style.background = ''; pill.style.color = ''; }
  }
  function flush() {
    if (!sheetOn() || !signedIn() || syncState.busy || !(S.queue || []).length) { paintSync(); return Promise.resolve(); }
    syncState.busy = true;
    // Scans go with the sign-in of the person who made them; one group per call.
    var tok = S.queue[0]._t || (S.auth ? S.auth.t : '');
    var batch = S.queue.filter(function (ev) { return (ev._t || tok) === tok; }).slice(0, 50).map(function (ev) { var c = Object.assign({}, ev); delete c._t; return c; });
    // text/plain keeps this a "simple" request, so Google Apps Script accepts it without a proxy.
    return fetch(S.settings.sheetUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ t: tok, station: S.settings.station || '', events: batch }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok && d.auth) {
          if (S.auth && tok !== S.auth.t) { // that person's sign-in ended: send their scans with the current sign-in, keeping their name in the note
            S.queue.forEach(function (ev) { if (ev._t === tok) { ev._t = S.auth.t; ev.note = (ev.note || '') + ' · scanned by ' + wname(ev.who); } }); save(); throw new Error('retry');
          }
          signOut('Your sign-in has ended. Please sign in again.'); throw new Error('signed out');
        }
        if (!d.ok) throw new Error(d.error || 'save failed');
        var ok = {}; (d.saved || []).forEach(function (id) { ok[id] = 1; });
        S.queue = S.queue.filter(function (ev) { return !ok[ev.id]; }); syncState.err = null; save();
        if (batch.some(function (ev) { return ev.type === 'WOSHORT' && ok[ev.id]; })) setTimeout(pull, 500); // the new work order gets its number on the sheet
        if ((d.refused || []).length) { toast('Not saved: ' + d.refused.map(function (x) { return x.why; }).join(' ')); d.refused.forEach(function (x) { if (x.type !== 'USAGE') use('no:' + x.type + ' ' + String(x.why || '').slice(0, 50)); }); }
      })
      .catch(function (err) { syncState.err = err.message === 'retry' ? null : (err.message || 'offline'); })
      .then(function () { syncState.busy = false; paintSync(); if ((S.queue || []).length && !syncState.err && signedIn()) return flush(); });
  }
  function applyRemote(d) {
    S.stock = d.stock || {};
    S.batches = {};
    (d.batches || []).forEach(function (b) {
      var hist = [{ stage: 0, by: b.by || 'Manager', qty: b.qty, rej: 0, t: b.created }];
      (b.steps || []).forEach(function (st, i) { if (st.at) hist.push({ stage: i + 1, by: st.by, qty: b.good, rej: 0, t: st.at, loc: i === 5 ? b.loc : undefined }); });
      S.batches[b.id] = { id: b.id, net: b.net, qty: b.qty, good: b.good, stage: b.stage, created: b.created, by: b.by, history: hist, loc: b.loc };
    });
    var maxSeq = Object.keys(S.batches).reduce(function (a, k) { return Math.max(a, parseInt(k.slice(3), 10) || 0); }, 0);
    S.seq = Math.max(S.seq || 0, maxSeq);
    if ((d.workers || []).length) S.workers = d.workers;
    if (d.rates) Object.keys(d.rates).forEach(function (id) { if (BY_ID[id]) BY_ID[id].perDay = Number(d.rates[id]) || 0; });
    S.log = d.log || [];
    if (d.boxes && typeof d.boxes === 'object') { S.boxes = d.boxes; S.layout = window.LAYOUT_VERSION; }
    if (Array.isArray(d.shelf)) { S.shelf = {}; d.shelf.forEach(function (c) { if (c.box && c.net) S.shelf[countKey(c.box, c.net)] = { box: c.box, net: c.net, qty: Number(c.qty) || 0, at: c.at, by: c.by, parts: c.parts || undefined }; }); }
    S.resetAt = d.resetAt || S.resetAt || '';
    if (Array.isArray(d.snaps)) S.snaps = d.snaps;
    if (Array.isArray(d.picks)) { S.picks = {}; d.picks.forEach(function (x) { if (x.state === 'undone') return; var p = S.picks[x.list] = S.picks[x.list] || { id: x.list, no: Number(x.no) || 0, created: x.created, by: x.by, state: x.state, off: !x.keep, boxed: !!x.boxed, doneBy: x.doneBy || '', doneAt: x.doneAt || '', lines: {} }; p.lines[x.net] = { qty: Number(x.qty) || 0, picked: Number(x.picked) || 0, note: x.note || '', from: x.from || [] }; if (x.state !== 'done') p.state = 'open'; }); }
    S.outToday = d.outToday && typeof d.outToday === 'object' ? d.outToday : null; S.outAt = d.at || now();
    if (Array.isArray(d.counts)) { S.counts = {}; d.counts.forEach(function (c) { if (c.box && c.net) S.counts[countKey(c.box, c.net)] = { box: c.box, net: c.net, qty: Number(c.qty) || 0, at: c.at, by: c.by, parts: c.parts || undefined }; }); }
    if (d.wo) S.wo = woFromRemote(d.wo);
    S.amzAcc = d.amz || null; // Amazon orders: only for the people the sheet allows (version 23)
    if (!S.amzAcc) { delete S.amzData; delete S.amzPack; delete S.amzHand; } // no access (any more): nothing of it stays on this phone
    S.sheetV = Number(d.v) || 0;
    S.win = d.win || 'Off'; // window racks switch (version 26)
    S.fbNew = Number(d.fbNew) || 0; NAV_NAME.feedback = 'Feedback' + (S.fbNew && can('Manager') ? ' (' + S.fbNew + ' new)' : '');
    seeAll();
    if (d.me && S.auth && d.me.id === S.auth.id) { S.auth.name = d.me.name; S.auth.level = d.me.level; } // a level change by the admin shows at once
    syncState.at = d.at || now(); syncState.err = null;
  }
  function pull() {
    if (!sheetOn() || !signedIn() || syncState.busy) return Promise.resolve(false);
    return flush().then(function () {
      if ((S.queue || []).length || !signedIn()) return false; // never overwrite scans that are not saved yet
      return fetch(S.settings.sheetUrl + '?t=' + encodeURIComponent(S.auth.t))
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d.ok && d.auth) { signOut('Your sign-in has ended. Please sign in again.'); return false; }
          if (!d.ok) throw new Error(/access key/i.test(d.error || '') ? 'sheet script is older than version 5' : (d.error || 'read failed'));
          var lv = S.auth.level, lr = canOrdersPage(), la = amzOk(); applyRemote(d); save(); if (S.auth.level !== lv || canOrdersPage() !== lr || amzOk() !== la) paintNav(); return true;
        })
        .catch(function (err) { syncState.err = err.message || 'offline'; return false; });
    }).then(function (changed) { paintSync(); return changed; });
  }
  // Is the person in the middle of something on this page? Then a background refresh must not redraw it:
  // a typed number, an open form, a preview or an open box would be lost (owner, 12 Nov 2026).
  function userBusy() {
    var a = document.activeElement;
    if (a && app.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.id !== 'scanIn') return true;
    var typed = Array.prototype.some.call(app.querySelectorAll('input, textarea'), function (i) {
      return i.type !== 'file' && i.type !== 'checkbox' && i.id !== 'scanIn' && i.id !== 'q' && i.id !== 'rq' && i.value !== i.defaultValue;
    });
    var picked = Array.prototype.some.call(app.querySelectorAll('select'), function (sel) { var o = sel.options[sel.selectedIndex]; return o && !o.defaultSelected && sel.selectedIndex !== 0; });
    return typed || picked || !!app.querySelector('#cntBar:not([hidden]), #bcApply, #xlPrev table, #snOut table, #boxInfo:not([hidden]), #chk:not([hidden]), #pFinal button, [data-pin] + input, td > .pin-in');
  }
  // Pages that only show numbers are redrawn when new data comes in; the scan station and forms are never redrawn by it.
  var LIVE_PAGES = ['dashboard', 'stock', 'racks', 'refill', 'log', 'pick', 'production'];
  function refreshPage() {
    var k = (location.hash || '#dashboard').slice(1);
    if (LIVE_PAGES.indexOf(k) >= 0 && !userBusy()) route();
  }
  setInterval(function () { pull().then(function (changed) { if (changed) refreshPage(); }); }, 20000);

  // ---------- app version: every phone updates itself (owner 24 Nov 2026) ----------
  // A phone tab left open keeps the code it loaded, even days later, while the data keeps syncing. So the app asks the web
  // server for version.json every few minutes and when the phone comes back to the tab; a newer version reloads the page
  // once nobody is in the middle of something. Unsent scans and all data are saved on the phone, so a reload loses nothing.
  // Release rule: bump APP_V here, in version.json and in the ?v= tags in index.html (tests/check-data.js checks they match).
  // The number = Google Sheet script version (14) + app update (.1, .2 ...).
  var APP_V = '31.2', newV = null, lastTouch = Date.now();
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { lastTouch = Date.now(); }, true); });
  function appIdle() { // nothing typed, camera closed, not saving, and no step open (or nobody touched the phone for 2 minutes)
    var open = sess.mode || sess.await || sess.woc || document.querySelector('#adjust .act, #adjust input');
    var si = document.getElementById('scanIn');
    return !userBusy() && !(si && si.value) && !document.body.classList.contains('cam-on') && !syncState.busy && (!open || Date.now() - lastTouch > 2 * 60000);
  }
  function goVersion(v) { // reload onto the new version; the address changes so the browser fetches the new page and code, not its saved copy
    try { sessionStorage.setItem('armorxUpd', JSON.stringify({ v: v, t: Date.now() })); } catch (e) {}
    var q = location.search.replace(/^\?/, '').split('&').filter(function (x) { return x && !/^u=/.test(x); });
    q.push('u=' + encodeURIComponent(v));
    location.replace(location.pathname + '?' + q.join('&') + location.hash);
  }
  function updateNow() {
    if (!newV) return;
    if (!appIdle()) return; // try again on the next check
    goVersion(newV);
  }
  function latestVersion() {
    if (location.protocol === 'file:' || !window.fetch) return Promise.resolve(window.ARMORX_TEST_LATEST || null);
    return fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { return d && d.v ? String(d.v) : null; }).catch(function () { return null; });
  }
  // Help page (owner 24 Nov 2026): every worker can see if their phone has the latest app, and update it with one tap.
  function helpVersion() {
    var el = document.getElementById('hVer'); if (!el) return;
    var sheet = sheetOn() ? '<div class="small muted">Google Sheet script version ' + esc(S.sheetV || '?') + '</div>' : '';
    el.innerHTML = '<div>This phone: app version <b>' + esc(APP_V) + '</b>. Checking for a newer app…</div>' + sheet;
    latestVersion().then(function (v) {
      if (!document.body.contains(el)) return;
      if (!v) { el.innerHTML = '<div>This phone: app version <b>' + esc(APP_V) + '</b>. Could not check for a newer app (no internet?).</div>' + sheet; return; }
      if (v === APP_V) { el.innerHTML = '<div class="help-ver-ok">✓ Your phone has the <b>latest app</b> (version ' + esc(APP_V) + ').</div>' + sheet; return; }
      el.innerHTML = '<div><b>A newer app is ready: version ' + esc(v) + '.</b> Your phone has version ' + esc(APP_V) + '.</div>' +
        '<button type="button" class="btn primary" id="hUpd">↻ Update now</button><div class="small muted">You stay signed in. Scans not sent yet are kept.</div>' + sheet;
      document.getElementById('hUpd').onclick = function () { goVersion(v); };
    });
  }
  function checkVersion() {
    if (location.protocol === 'file:' || !window.fetch) return;
    if (newV) { updateNow(); return; }
    latestVersion().then(function (v) {
      if (!v || v === APP_V) return;
      var tried = null; try { tried = JSON.parse(sessionStorage.getItem('armorxUpd') || 'null'); } catch (e) {}
      if (tried && tried.v === v && Date.now() - tried.t < 10 * 60000) return; // just reloaded for it: the web server can lag a few minutes
      newV = v; updateNow();
    });
  }
  setInterval(checkVersion, 3 * 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkVersion(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) checkVersion(); }); // a tab brought back from the browser's memory
  setTimeout(checkVersion, 5000);

  // ---------- router ----------
  // Amazon orders (owner 13 Dec 2026, Code.gs v23): its own file (amazon.js), built hidden: only who the sheet allows sees it
  var AMZ = window.ArmorXAmazon ? window.ArmorXAmazon({ S: function () { return S; }, esc: esc, h: h, toast: toast, beep: beep, printNow: printNow, printLabels: printLabels, sheetCall: sheetCall, sheetOn: sheetOn, sheetUrl: sheetUrl, can: can,
    tipBtn: tipBtn, save: save, queue: queue, racksOn: function () { return winOn(); }, toPick: function (t) { pickPrefill = t; if (location.hash === '#pick') route(); else location.hash = '#pick'; },
    winStock: function (k) { var n = winFrom(k.h, k.w, k.feet, k.col); if (!n || !netVisible(n)) return null; return { id: n.id, free: Math.max(0, onHand(n.id) - pickLeft(n.id) - keptLeft(n.id)), where: pickBox(n) }; }, newId: newId, now: now, fmtT: fmtT, wname: wname, cusTake: cusTake, woPrintMany: woPrintMany, woNetList: woNetList, cusSubs: cusSubs, cusSubOf: cusSubOf, woWhere: woWhere, isToday: isToday, userBusy: userBusy, route: function () { route(); } }) : null;
  function amzOk() { return !!AMZ && signedIn() && (sheetOn() ? !!(S.amzAcc && S.amzAcc.access) : can('Owner')); } // demo: the owner sees it
  function viewAmazon() { AMZ.view(); }
  var VIEWS = { amazon: viewAmazon, dashboard: viewDashboard, scan: viewScan, orders: viewOrders, production: viewProduction, stock: viewStock, racks: viewRacks, refill: viewRefill, pick: viewPick, print: viewPrint, help: viewHelp, log: viewLog, people: viewPeople, settings: viewSettings, feedback: viewFeedback, usage: viewUsage };
  // Who sees which page. Floor work (scan, pick, refill, rack map) is open to everyone: staff rotate.
  var NEED = { dashboard: 'Manager', production: 'Manager', stock: 'Manager', print: 'Manager', log: 'Manager', people: 'Admin', settings: 'Admin', usage: 'Admin' };
  function paintNav() {
    var on = signedIn();
    document.getElementById('tabs').hidden = !on;
    document.querySelectorAll('#tabs a').forEach(function (a) { var k = a.getAttribute('href').slice(1); a.hidden = !navOk(k); }); // Work orders: managers, or label printing today
    var me = document.getElementById('meChip');
    if (me) { me.hidden = !on; if (on) { me.querySelector('.n').textContent = S.auth.name + (S.auth.level !== 'Worker' && S.auth.level !== S.auth.name ? ' · ' + S.auth.level : ''); } }
    paintBottom(on);
  }
  // phones (owner 2 Dec 2026): a bottom bar with the few pages each person uses most; "More" opens the rest
  function navOk(k) { return k === 'orders' ? canOrdersPage() : k === 'amazon' ? amzOk() : k === 'print' ? can('Manager') || canOrders() : can(NEED[k] || 'Worker'); } // label printing rights also open Setup labels (owner 19 Dec 2026: all printing)
  var NAV_NAME = { amazon: 'Amazon orders', dashboard: 'Dashboard', scan: 'Scan', pick: 'Pick list', orders: 'Work orders', production: 'Production', stock: 'Stock', racks: 'Rack map', refill: 'Refill list', help: 'Help', print: 'Setup labels', log: 'Scan log', people: 'People', settings: 'Settings', feedback: 'Feedback', usage: 'How it is used' };
  var NAV_ICON = { dashboard: '▦', scan: '⌁', pick: '☰', orders: '⚙', racks: '▤', help: '?' };
  function paintBottom(on) {
    var bar = document.getElementById('bnav');
    if (!bar) { bar = document.createElement('nav'); bar.id = 'bnav'; bar.className = 'bnav'; bar.setAttribute('aria-label', 'Pages'); document.body.appendChild(bar); }
    bar.hidden = !on; document.body.classList.toggle('has-bnav', !!on); if (!on) return;
    var cur = (location.hash || '').slice(1).split('?')[0] || 'scan';
    var main = (can('Manager') ? ['scan', 'pick', 'orders', 'dashboard'] : ['scan', 'pick', 'racks', 'help']).filter(navOk);
    var more = ['amazon', 'dashboard', 'orders', 'racks', 'refill', 'stock', 'production', 'print', 'log', 'help', 'feedback', 'usage', 'people', 'settings'].filter(function (k) { return main.indexOf(k) < 0 && navOk(k); });
    bar.innerHTML = main.map(function (k) { return '<a href="#' + k + '"' + (cur === k ? ' class="on"' : '') + '><i>' + (NAV_ICON[k] || '•') + '</i>' + esc(NAV_NAME[k]) + '</a>'; }).join('') +
      '<button type="button" id="bMore"' + (main.indexOf(cur) < 0 ? ' class="on"' : '') + '><i>⋯</i>More</button>' +
      '<div class="bmore" id="bMoreP" hidden>' + more.map(function (k) { return '<a href="#' + k + '"' + (cur === k ? ' class="on"' : '') + '>' + esc(NAV_NAME[k]) + '</a>'; }).join('') + '<button type="button" id="bSo">Sign out' + (S.auth ? ' (' + esc(S.auth.name) + ')' : '') + '</button></div>';
    var p = document.getElementById('bMoreP');
    document.getElementById('bMore').onclick = function (e) { e.stopPropagation(); p.hidden = !p.hidden; };
    p.querySelectorAll('a').forEach(function (a) { a.onclick = function () { p.hidden = true; }; });
    document.getElementById('bSo').onclick = function () { p.hidden = true; signOut(); };
  }
  document.addEventListener('click', function (e) { var p = document.getElementById('bMoreP'); if (p && !p.hidden && !e.target.closest('#bnav')) p.hidden = true; });
  // laptops (owner 6 Dec 2026): one row of tabs. Managers see the pages they use most; the rest and Sign out sit under More.
  var TOP_MORE = ['amazon', 'refill', 'help', 'feedback', 'print', 'log', 'usage', 'people', 'settings'];
  function paintTopMore(cur) {
    var tabs = document.getElementById('tabs'), more = can('Manager') ? TOP_MORE.filter(navOk) : [];
    tabs.querySelectorAll('a').forEach(function (a) { a.classList.toggle('t-more', more.indexOf(a.getAttribute('href').slice(1)) >= 0); });
    var b = document.getElementById('tMore'), p = document.getElementById('tMoreP');
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.id = 'tMore'; b.className = 't-morebtn'; tabs.appendChild(b);
      p = document.createElement('div'); p.id = 'tMoreP'; p.className = 'tmore'; p.hidden = true; tabs.parentNode.appendChild(p);
      b.onclick = function (e) { e.stopPropagation(); p.hidden = !p.hidden; };
      document.addEventListener('click', function (e) { if (!p.hidden && !e.target.closest('#tMoreP')) p.hidden = true; }); }
    b.hidden = !more.length; b.classList.toggle('on', more.indexOf(cur) >= 0); b.innerHTML = (more.indexOf(cur) >= 0 ? esc(NAV_NAME[cur]) : 'More') + ' ▾';
    p.innerHTML = more.map(function (k) { return '<a href="#' + k + '"' + (cur === k ? ' class="on"' : '') + '>' + esc(NAV_NAME[k]) + '</a>'; }).join('') + '<button type="button" id="tSo">Sign out' + (S.auth ? ' (' + esc(S.auth.name) + ')' : '') + '</button>';
    p.hidden = true;
    p.querySelectorAll('a').forEach(function (a) { a.onclick = function () { p.hidden = true; }; });
    document.getElementById('tSo').onclick = function () { p.hidden = true; signOut(); };
    document.body.classList.toggle('top-more', more.length > 0); // the Sign out button moves into More
  }
  var lastPage = '';
  var afterRoute = null; // something to do once the next page is drawn (Refill list → Fill opens IN on the Scan station)
  function route() {
    document.removeEventListener('click', refocus); document.body.classList.remove('pop-on');
    paintNav();
    if (!signedIn()) { document.querySelectorAll('#tabs a').forEach(function (a) { a.classList.remove('on'); }); viewSignIn(); paintSync(); return; }
    var k = (location.hash || '').slice(1).split('?')[0]; // #help?q=words opens Help with a search
    if (!VIEWS[k] || !navOk(k)) { k = can('Manager') && !TOUCH ? 'dashboard' : 'scan'; history.replaceState(null, '', location.pathname + location.search + '#' + k); paintNav(); } // the bottom bar marks the page shown, not the one asked for
    document.body.classList.toggle('nl', newLook());
    document.querySelectorAll('#tabs a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('href') === '#' + k); });
    paintTopMore(k);
    if (k === 'orders' && lastPage !== 'orders' && !woView.keep) woView.tab = ''; // coming back to Work orders: the Orders list again
    woView.keep = false; if (lastPage !== k) { use('page:' + k); var lk = 'look:' + (newLook() ? 'new' : 'old'); if (!(S.use && S.use.c && S.use.c[lk])) use(lk); /* which look, once per send */ if (lastPage) window.scrollTo(0, 0); /* a new page opens at its top (owner 20 Dec 2026) */ if (k === 'feedback') { fbView.list = null; fbView.page = lastPage && lastPage !== 'feedback' ? lastPage : fbView.page; } if (k === 'usage') useView.data = null; } lastPage = k;
    VIEWS[k]();
    sheetOldBar();
    if (afterRoute && afterRoute.k === k) { var ar = afterRoute.f; afterRoute = null; ar(); }
    var cb = app.querySelector('.chkBtn'); if (cb) cb.onclick = function (e) { e.stopPropagation(); openCheck(); }; // Check: Scan station, Rack map, Dashboard
    paintSync(); setTopH();
  }
  function sheetOldBar() { // owner and admins: one clear line when the Google Sheet script is older than this app needs
    var need = parseInt(APP_V, 10), v = S.sheetV || 0;
    if (!sheetOn() || !v || v >= need || !can('Admin') || !app.firstChild) return;
    app.insertAdjacentHTML('afterbegin', '<div class="note sheet-old small"><b>The Google Sheet script is version ' + esc(v) + '. This app needs version ' + need + '.</b> Paste the new google-sheet/Code.gs into Apps Script and deploy a new version. Until then the newest features say they need it.</div>');
  }
  function setTopH() { var t = document.querySelector('header.top'); if (t) document.documentElement.style.setProperty('--top-h', t.offsetHeight + 'px'); } // sticky bars sit under the top bar
  window.addEventListener('resize', setTopH);
  if (window.ResizeObserver && document.querySelector('header.top')) new ResizeObserver(setTopH).observe(document.querySelector('header.top'));
  window.addEventListener('hashchange', route);
  load();
  if (/^#setup=/.test(location.hash || '')) history.replaceState(null, '', location.pathname + location.search); // old setup links: the PIN sign-in replaces them
  if (S.settings && S.settings.sheetKey) { delete S.settings.sheetKey; save(); }
  document.getElementById('soBtn').onclick = function () { signOut(); };
  if (signedIn()) { sess.emp = S.auth.id; S.settings.me = S.auth.id; if (!worker(S.auth.id)) S.workers.push({ id: S.auth.id, name: S.auth.name, role: '' }); }
  if (!location.hash && TOUCH) history.replaceState(null, '', location.pathname + location.search + '#scan');
  setInterval(function () { useSend(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (document.hidden) useSend(true); });
  route(); if (sheetOn() && signedIn()) pull().then(function (c) { if (c) refreshPage(); });
  window.ArmorX = { handle: handle, state: function () { return S; } };
})();
