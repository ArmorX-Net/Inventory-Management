/* ArmorX Inventory: Amazon orders page (owner 13 Dec 2026; simple files-only page owner 19 Dec 2026, needs Code.gs version 23+).
   Replaces the packing sticker Excel (Shipment Order Label V.7 + Word labels) and the window part of the Inventory Check Tool.
   Built hidden: the Google Sheet script decides who sees it (Trial = the Owner only), and refuses everyone else.
   The team downloads Amazon's reports from Seller Central on any PC and uploads them here (no office PC, no Refresh).
   Home = three jobs, each in 3 steps:
   - Make window nets (Unshipped file): 1 upload, 2 check the list, 3 send to production + labels.
   - Pack parcels (Waiting for pickup file): 1 upload, 2 scan the shipping labels in printer order, 3 print one sticker per parcel in that order.
   - Hand over (same file): 1 upload, 2 scan each parcel at pickup (ready custom nets become Shipped, not in Trial), 3 check.
   Text on screen stays short and plain. Solid black on paper. */
(function () {
  'use strict';
  var TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  // only these columns are kept from an Amazon file (same as the sheet): never the buyer's name, phone, e-mail or address
  var COLS = {
    WAITING_FOR_PICKUP: ['order-id', 'tracking-id', 'expected-ship-date', 'sku', 'quantity-purchased', 'package-identifier', 'pickup-slot', 'order-item-id', 'verge-of-cancellation', 'verge-of-lateshipment'],
    UNSHIPPED: ['order-id', 'order-item-id', 'purchase-date', 'promise-date', 'sku', 'quantity-purchased', 'quantity-to-ship', 'ship-service-level', 'is-prime', 'fulfilled-by', 'verge-of-cancellation', 'verge-of-lateshipment'],
    PICKED_UP: ['order-id', 'tracking-id', 'picked-up-date', 'sku', 'quantity-purchased', 'current-shipment-status']
  };
  var SC = 'https://sellercentral.amazon.in/order-reports-and-feeds/reports/'; // where the team downloads each report (links from the old Excel tools)
  var COLOUR = { BK: 'Black', WH: 'White', GR: 'Grey', CR: 'Cream', YW: 'Yellow' };
  // each report: [Amazon name, what people call it, Seller Central link, steps to download it]
  var REP = { W: ['WAITING_FOR_PICKUP', 'Waiting for pickup', SC + 'easyship', ['Open Seller Central', 'Reports → Order reports → Easy Ship', 'Pick Waiting for pickup', 'Tap Download and save the file']],
    U: ['UNSHIPPED', 'Unshipped orders', SC + 'unshippedOrders', ['Open Seller Central', 'Reports → Order reports → Unshipped orders', 'Tap Request report, wait a minute', 'Tap Download and save the file']],
    P: ['PICKED_UP', 'Picked up', SC + 'easyship', ['Open Seller Central', 'Reports → Order reports → Easy Ship', 'Pick Picked up (yesterday)', 'Tap Download and save the file']] };
  var JOBS = { make: { icon: '🧵', title: 'Make window nets', when: 'Morning', k: 'U' },
    pack: { icon: '📦', title: 'Pack parcels', when: 'Afternoon', k: 'W' },
    hand: { icon: '🚚', title: 'Hand over to the courier', when: 'At pickup', k: 'W' } };

  window.ArmorXAmazon = function (L) {
    var esc = L.esc, A = { tab: 'home', days: null, untick: {}, msg: '', busy: false, q: '', edit: null };
    function S() { return L.S(); }
    function D() { return S().amzData || null; } // the last Amazon data, kept on this phone (works offline)
    function el(id) { return document.getElementById(id); }
    function onPage() { return (location.hash || '').slice(1).split('?')[0] === 'amazon'; }
    function rows(k) { var d = D(), r = d && d.reports && d.reports[k]; if (!r) return []; return r.rows.map(function (a) { var o = {}; r.cols.forEach(function (c, i) { o[c] = String(a[i] == null ? '' : a[i]); }); return o; }); }
    function tm(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''; }
    function norm(c) { return String(c || '').trim().toUpperCase().replace(/\s+/g, ''); }
    function sku(s) { // window SKU: MQ-60x90-BK / MQW-60x90-BK; feet = both sides under 11
      var m = /^(MQW?)-(\d+(?:\.\d+)?)[xX](\d+(?:\.\d+)?)-(BK|WH|GR|CR|YW)$/.exec(String(s || '').trim().toUpperCase());
      if (!m) return null; var h = Number(m[2]), w = Number(m[3]);
      return { pre: m[1], h: h, w: w, c2: m[4], col: COLOUR[m[4]], feet: h < 11 && w < 11, size: m[2] + 'x' + m[3] };
    }
    function brand(s) { return String(s || '').replace(/^NYL-/i, 'BC-').replace(/^NET-/i, 'AX-'); } // old macro swap, on the SKU start only (never inside notes)
    function day(iso) { var m = /(\d{4}-\d{2}-\d{2})/.exec(String(iso || '')); return m ? m[1] : ''; }
    function dayText(d) { if (!d) return 'No date'; var x = new Date(d + 'T12:00:00'); return x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); }
    function tip(k) { return L.tipBtn ? L.tipBtn(k) : ''; }

    // ---------- the files (uploaded by hand from any PC) ----------
    function st() { var x = (D() && D().state) || {}; x.got = x.got || {}; x.by = x.by || {}; x.rows = x.rows || {}; return x; }
    function t0(k) { var g = st().got[k]; return g ? new Date(g).getTime() : 0; }
    function today(k) { var at = t0(k); return !!at && new Date(at).toDateString() === new Date().toDateString(); }
    function fileCount(k) { // what the file holds, in the team's words
      if (k === 'W') { var n = parcels().length; return n + ' parcel' + (n === 1 ? '' : 's'); }
      if (k === 'U') { var o = {}; rows('U').forEach(function (r) { o[r['order-id']] = 1; }); var m = Object.keys(o).length; return m + ' order' + (m === 1 ? '' : 's'); }
      var p = rows(k).length; return p + ' row' + (p === 1 ? '' : 's');
    }
    function whereHtml(k) {
      var R = REP[k];
      return '<details class="amz-where"><summary>Where do I get this file?</summary><ol>' + R[3].map(function (s, i) { return '<li>' + (i === 0 ? '<a href="' + R[2] + '" target="_blank" rel="noopener">' + esc(s) + '</a>' : esc(s)) + '</li>'; }).join('') + '<li>Come back here and drop the file in the box (or tap it)</li></ol>' +
        '<div class="small muted">Any PC works. Only order numbers, tracking IDs, SKUs, quantities and dates are kept: names, phones and addresses never leave the computer.</div></details>';
    }
    function fileTile(k) { // step 1 of every job: a big drop box, then a big tick once the file is in
      var R = REP[k], at = t0(k);
      if (!at) return '<div class="amz-drop" data-amz-drop="' + k + '" data-amz-load="' + k + '" role="button" tabindex="0"><div class="amz-drop-i">⬆</div><b>Drop the ' + esc(R[1]) + ' file here</b><div class="small">or tap to choose it</div></div>' + whereHtml(k);
      var td = today(k);
      return '<div class="amz-file ' + (td ? 'amz-file-ok' : 'amz-file-old') + '" data-amz-drop="' + k + '"><span class="amz-tick">' + (td ? '✓' : '!') + '</span><div class="amz-file-t"><b>' + esc(R[1]) + ' file loaded</b>' +
        '<div class="small">' + esc(td ? tm(st().got[k]) : L.fmtT(st().got[k])) + (st().by[k] ? ' · ' + esc(st().by[k]) : '') + ' · ' + esc(fileCount(k)) + '</div>' +
        (td ? '' : '<div class="small amz-badt">Not from today. Load today\'s file.</div>') + '</div><button type="button" class="btn' + (td ? '' : ' primary') + '" data-amz-load="' + k + '">Load a newer file</button></div>' + (td ? '' : whereHtml(k));
    }
    function bindFiles() {
      document.querySelectorAll('[data-amz-load]').forEach(function (x) {
        var go = function (e) { if (e && e.target.closest('a,summary')) return; A.want = x.dataset.amzLoad; var f = el('amzFile'); if (f) f.click(); };
        x.onclick = go; x.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
      });
      document.querySelectorAll('[data-amz-drop]').forEach(function (x) {
        x.ondragover = function (e) { e.preventDefault(); x.classList.add('amz-over'); };
        x.ondragleave = function () { x.classList.remove('amz-over'); };
        x.ondrop = function (e) { e.preventDefault(); x.classList.remove('amz-over'); var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) loadFile(f, x.dataset.amzDrop); };
      });
      var f = el('amzFile'); if (f) f.onchange = function () { if (f.files[0]) loadFile(f.files[0], A.want); f.value = ''; };
    }
    function load(quiet) { // the Amazon data from the sheet
      if (!L.sheetOn()) return Promise.resolve(false);
      return fetch(L.sheetUrl() + '?t=' + encodeURIComponent(S().auth.t) + '&amz=1').then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) { if (!quiet) A.msg = d.error || 'Could not read the Amazon data.'; return false; }
        S().amzData = d; L.save(); return true;
      }).catch(function () { if (!quiet) A.msg = 'No internet: showing the last Amazon data on this phone.'; return false; });
    }
    // the Amazon report file (tab-separated text or CSV)
    function parseFile(text, want) { // want: the report the person chose (W, U, P); the columns must fit it
      var lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(function (x) { return x.trim(); }); if (lines.length < 1) return null;
      var tab = lines[0].indexOf('\t') >= 0, split = tab ? function (l) { return l.split('\t'); } : function (l) { var out = [], cur = '', q = false; for (var i = 0; i < l.length; i++) { var c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
      var hdr = split(lines[0]).map(function (x) { return x.trim().toLowerCase(); });
      var trk = hdr.indexOf('tracking-id') >= 0, uns = !trk && (hdr.indexOf('promise-date') >= 0 || hdr.indexOf('quantity-to-ship') >= 0);
      var rep = hdr.indexOf('picked-up-date') >= 0 || hdr.indexOf('current-shipment-status') >= 0 ? 'PICKED_UP' : trk ? 'WAITING_FOR_PICKUP' : uns ? 'UNSHIPPED' : '';
      if (want === 'U' && !uns) return { error: 'This is not the Unshipped orders file (it has ' + (trk ? 'tracking IDs: it looks like an Easy Ship file' : 'other columns') + ').' };
      if ((want === 'W' || want === 'P') && !trk) return { error: 'This is not an Easy Ship file: it has no tracking-id column.' + (uns ? ' It looks like the Unshipped orders report.' : '') };
      if (want === 'W' && rep === 'PICKED_UP') return { error: 'This is the Picked up file, not Waiting for pickup.' };
      if (want === 'P') rep = 'PICKED_UP';
      if (!rep || hdr.indexOf('order-id') < 0) return null;
      var keep = COLS[rep];
      return { report: rep, rows: lines.slice(1).map(function (l) { var v = split(l), o = {}; hdr.forEach(function (k, i) { if (keep.indexOf(k) >= 0) o[k] = String(v[i] == null ? '' : v[i]).trim(); }); return o; }).filter(function (o) { return o['order-id']; }) };
    }
    function loadFile(f, want) {
      var rd = new FileReader();
      rd.onload = function () {
        var p = parseFile(rd.result, want);
        if (p && p.error) { A.msg = p.error + ' Nothing was loaded.'; A.bad = true; paint(); return; }
        if (!p) { A.msg = 'This is not an Amazon Waiting for pickup, Unshipped or Picked up file. Nothing was loaded.'; A.bad = true; paint(); return; }
        A.msg = 'Loading ' + p.rows.length + ' rows…'; A.bad = false; A.busy = 'file'; paint();
        L.sheetCall({ action: 'amzload', report: p.report, rows: p.rows }).then(function (r) {
          A.busy = false; A.bad = !r.ok;
          A.msg = r.ok ? ({ WAITING_FOR_PICKUP: 'Waiting for pickup', UNSHIPPED: 'Unshipped orders', PICKED_UP: 'Picked up' })[p.report] + ' file loaded: ' + r.rows + ' rows.' : (r.error || 'Not loaded.');
          return load(true);
        }).then(paint).catch(function () { A.busy = false; A.bad = true; A.msg = 'No internet: the file was not loaded.'; paint(); });
      };
      rd.readAsText(f);
    }

    // ---------- what is in each parcel ----------
    function custom(order) { var d = D(); return d && d.custom && d.custom[order] || null; }
    function parcels() { // Waiting for pickup: one parcel per order + tracking ID
      var map = {}, list = [];
      rows('W').forEach(function (r) {
        var k = r['order-id'] + '|' + r['tracking-id'];
        if (!map[k]) { map[k] = { order: r['order-id'], trk: r['tracking-id'], items: [] }; list.push(map[k]); }
        map[k].items.push(r);
      });
      var per = {}; list.forEach(function (p) { (per[p.order] = per[p.order] || []).push(p); });
      list.forEach(function (p) { var a = per[p.order]; p.of = a.length; p.no = a.indexOf(p) + 1; });
      return list;
    }
    function findParcel(code) { var c = norm(code); if (!c) return null; var ps = parcels(); return ps.filter(function (p) { return norm(p.trk) === c; })[0] || ps.filter(function (p) { return norm(p.order) === c && p.of === 1; })[0] || null; }
    function cusLines(c) { return c.lines.map(function (l) { return 'CUSTOM ' + l.h + 'x' + l.w + ' ' + l.unit + ' ' + l.col + ' - Qty - ' + (l.qty || 1); }); }
    // owner 22 Dec 2026: a customer buys standard nets on Amazon, then asks us to make them to their own size; the team writes the order in the
    // custom order sheet and the made nets ship in that parcel. The parcel always holds the nets Amazon sold: the sheet lines print as CUSTOM,
    // and an Amazon net prints only for the nets the sheet does not cover (3 custom + 2 standard). MQW items are covered first, then the
    // closest size and colour (cm or inches, either way round), so the same net is never on the sticker twice.
    var DOORCOL = { BK: 'BLACK', RB: 'BLACK', BRW: 'BROWN', TBR: 'BROWN', GR: 'GREY', RG: 'GREY' };
    function netSku(s) { // a net Amazon sold: window / exhaust (MQ-, MQW-) or door (MQDR-, MQD-, MQ-DR-); size in cm, small side first
      var k = sku(s), m;
      if (k) { var f = k.feet ? 30.48 : 1; return { mqw: k.pre === 'MQW', col: COLOUR[k.c2].toUpperCase(), cm: [k.h * f, k.w * f].sort(function (a, b) { return a - b; }) }; }
      m = /^MQ(?:-?DR|D)-(\d+(?:\.\d+)?)[xX](\d+(?:\.\d+)?)-([A-Z]+)$/.exec(String(s || '').trim().toUpperCase());
      return m ? { mqw: false, door: true, col: DOORCOL[m[3]] || m[3], cm: [Number(m[1]), Number(m[2])].sort(function (a, b) { return a - b; }) } : null;
    }
    function cusCm(l) { var f = { CM: 1, IN: 2.54, INCH: 2.54, FT: 30.48 }[String(l.unit || '').toUpperCase()], h = parseFloat(l.h), w = parseFloat(l.w); return f && h > 0 && w > 0 ? [h * f, w * f].sort(function (a, b) { return a - b; }) : null; }
    function fit(p) { // which Amazon nets of this parcel the order sheet covers; what is left prints as the Amazon SKU
      var c = custom(p.order), items = p.items.map(function (r) { var q = Number(r['quantity-purchased']) || 1, k = netSku(r.sku); return { r: r, k: k, qty: q, left: q }; });
      var lines = c && c.lines.length ? c.lines.map(function (l) { var q = Number(l.qty) || 1; return { l: l, cm: cusCm(l), col: String(l.col || '').toUpperCase(), qty: q, left: q }; }) : [];
      if (lines.length) {
        var pairs = [];
        items.forEach(function (it) { if (!it.k) return; lines.forEach(function (ln) {
          var near = it.k.cm && ln.cm && Math.abs(it.k.cm[0] - ln.cm[0]) <= 8 && Math.abs(it.k.cm[1] - ln.cm[1]) <= 8;
          pairs.push({ it: it, ln: ln, sc: (near ? 4 : 0) + (it.k.col === ln.col ? 2 : 0) + (it.k.mqw ? 1 : 0) });
        }); });
        pairs.sort(function (a, b) { return b.sc - a.sc; });
        pairs.forEach(function (x) { var n = Math.min(x.it.left, x.ln.left); x.it.left -= n; x.ln.left -= n; });
      }
      var amz = items.reduce(function (a, it) { return a + (it.k ? it.qty : 0); }, 0), cus = lines.reduce(function (a, ln) { return a + ln.qty; }, 0);
      return { c: lines.length ? c : null, items: items, amz: amz, cus: cus, std: items.reduce(function (a, it) { return a + (it.k ? it.left : 0); }, 0) };
    }
    function stickerLines(p) { // the old macro's text: "SKU - Qty - n" per item; custom nets show their sizes from the order sheet
      var f = fit(p), out = f.c ? cusLines(f.c) : [];
      f.items.forEach(function (it) { if (it.left > 0) out.push(brand(String(it.r.sku || '')) + ' - Qty - ' + it.left); });
      return out;
    }
    function fitCheck(p) { // managers only, on screen: the order sheet and Amazon's order do not add up
      var f = fit(p); if (!f.c) return '';
      if (f.cus > f.amz) return 'Check: the order sheet has ' + f.cus + ' net' + (f.cus === 1 ? '' : 's') + ', Amazon sold ' + f.amz + '.';
      if (f.std) return 'Check: ' + f.cus + ' custom + ' + f.std + ' standard = ' + f.amz + ' net' + (f.amz === 1 ? '' : 's') + ' Amazon sold.';
      return '';
    }
    function where(p) { // where the nets of this parcel are
      var out = [], os = (S().wo && S().wo.orders) || {}, c = custom(p.order), sent = {};
      Object.keys(os).forEach(function (k) {
        var o = os[k]; if (o.purpose !== 'Custom' || !o.nets) return;
        L.woNetList(o).forEach(function (x) { var sb = L.cusSubOf(o, x); if (sb.id !== p.order) return; var w = x.st === 'ready' ? 'ready' : x.st === 'shipped' ? 'shipped' : x.st === 'rejected' ? 'rejected' : 'in production'; var key = (sb.amz ? 'Window ' : 'Custom ') + w + ' (' + o.id + ')'; sent[key] = (sent[key] || 0) + 1; });
      });
      Object.keys(sent).forEach(function (k) { out.push(sent[k] + ' ' + k); });
      if (c && !Object.keys(sent).length) out.push('Custom: ' + (c.app || c.prod || 'not sent yet'));
      p.items.forEach(function (r) { var k = sku(r.sku); if (k && k.feet) out.push(k.size + ' ' + k.col + ': ready stock'); else if (k && !c && !Object.keys(sent).length) out.push(k.size + ' ' + k.col + ': stock'); });
      return out.join(' · ');
    }
    function pack() { var s = S(); s.amzPack = s.amzPack || { list: [] }; return s.amzPack; }
    function stickerText(e) { var p = findParcel(e.trk); if (e.text) return e.text.split('\n'); return p ? stickerLines(p) : []; }
    function sticker(e, part, parts, lines) {
      var d = document.createElement('div'), n = lines.length, long = lines.reduce(function (a, l) { return Math.max(a, l.length); }, 0), lv = n <= 3 ? 1 : n <= 5 ? 2 : n <= 8 ? 3 : 4, cls; // long lines get a smaller size (never cut off)
      if (lv < 4 && long > 26) lv = Math.max(lv, 2); if (lv < 4 && long > 32) lv = 3; cls = 'amz-l' + lv;
      d.className = 'lbl lbl-amz ' + cls;
      d.innerHTML = '<div class="as-top"><span class="as-trk">' + esc(e.trk) + '</span>' + (e.of > 1 || parts > 1 ? '<span class="as-no">' + (e.of > 1 ? 'P' + e.no + '/' + e.of : '') + (parts > 1 ? ' ' + part + '/' + parts : '') + '</span>' : '') + '</div>' +
        '<div class="as-id">' + esc(e.order) + '</div><div class="as-items">' + lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>';
      return d;
    }
    function stickers(list) { // one sticker per parcel in scan order; a long list goes on two columns, then onto more stickers (2/2)
      var out = [];
      list.forEach(function (e) {
        if (e.bad) return;
        var lines = stickerText(e), per = 14, parts = Math.max(1, Math.ceil(lines.length / per));
        for (var i = 0; i < parts; i++) out.push(sticker(e, i + 1, parts, lines.slice(i * per, (i + 1) * per)));
      });
      return out;
    }

    // ---- a sticker printed, then the order changed (owner 23 Dec 2026, Code.gs v29) ----
    // Every printed sticker is kept (AMZPRINT: tracking, order and the text the app made). When the order sheet or the Amazon file now gives
    // another text, or the order has a new tracking ID, managers see the parcel and print that one sticker again.
    function printedBy() { // the last printed sticker per tracking ID: the sheet, plus prints on this phone not sent yet
      var by = {};
      ((D() && D().printed) || []).concat(S().amzPrinted || []).forEach(function (x) { var k = norm(x.trk); if (k && (!by[k] || by[k].t < x.t)) by[k] = x; });
      return by;
    }
    function recordPrint(list) { // pack entries or parcels that were just printed
      var s = S(); s.amzPrinted = (s.amzPrinted || []).filter(function (x) { return Date.now() - new Date(x.t).getTime() < 4 * 864e5; });
      list.forEach(function (e) {
        var p = e.trk && findParcel(e.trk); if (!p) return;
        var ev = { id: L.newId(), type: 'AMZPRINT', trk: p.trk, order: p.order, auto: stickerLines(p).join('\n'), t: L.now() };
        s.amzPrinted.push({ id: ev.id, trk: ev.trk, order: ev.order, auto: ev.auto, t: ev.t }); if (!L.sheetOn() || (s.sheetV || 0) >= 29) L.queue(ev); // an older sheet script would refuse it
      });
      L.save();
    }
    function changed() {
      if (!D()) return [];
      var by = printedBy(), ps = parcels(), handed = {}, out = [], inFile = {}, gone = {};
      handList().forEach(function (x) { handed[norm(x.trk)] = 1; });
      ((D() && D().hand) || []).concat((S().amzHand || []).filter(function (x) { return !x.undone; })).forEach(function (x) { gone[norm(x.trk)] = 1; }); // handed over on any day: that parcel left, it is not a new label
      ps.forEach(function (p) { inFile[norm(p.trk)] = 1; });
      ps.forEach(function (p) {
        if (handed[norm(p.trk)]) return;
        var rec = by[norm(p.trk)];
        if (rec) { var now = stickerLines(p).join('\n'); if (now !== rec.auto) out.push({ kind: 'sticker', p: p, was: rec.auto, now: now }); return; }
        var old = Object.keys(by).map(function (k) { return by[k]; }).filter(function (x) { return x.order === p.order && !inFile[norm(x.trk)] && !gone[norm(x.trk)]; })[0];
        if (old) out.push({ kind: 'label', p: p, oldTrk: old.trk });
      });
      return out;
    }
    function changedCard() { // managers only
      if (!L.can('Manager')) return '';
      var c = changed(); if (!c.length) return '';
      return '<section class="card amz-warn amz-chg" role="status"><h3>' + c.length + ' parcel' + (c.length > 1 ? 's' : '') + ' changed after the sticker was printed</h3>' + c.map(function (x) {
        return '<div class="amz-chg-r"><div><b>' + esc(x.p.order) + '</b> · ' + esc(x.p.trk) + '<div class="small">' + (x.kind === 'label' ? 'New shipping label: the sticker was printed for ' + esc(x.oldTrk) + '.'
          : 'The order changed. Sticker said: ' + esc(x.was.split('\n').join(' · ') || 'nothing') + '. Now: <b>' + esc(x.now.split('\n').join(' · ')) + '</b>.') + '</div></div>' +
          '<button type="button" class="btn primary" data-amz-re="' + esc(x.p.trk) + '">Print new sticker</button></div>';
      }).join('') + '<div class="small">Swap the sticker on that parcel, and the nets inside if they changed. The line goes once the new sticker is printed.</div></section>';
    }
    function printOne(e) { // one parcel's sticker again, from the order sheet as it is now (an edited sticker keeps its edit)
      var p = e && e.trk && findParcel(e.trk); if (!p) return;
      L.printNow(stickers([e.order ? e : { trk: p.trk, order: p.order, no: p.no, of: p.of }]), 'S'); recordPrint([p]); paint();
    }
    function bindReprint() { document.querySelectorAll('[data-amz-re]').forEach(function (b) { b.onclick = function () { printOne({ trk: b.dataset.amzRe }); }; }); }

    // ---------- page ----------
    function view() {
      if (!D() && L.sheetOn() && !A.loaded) { A.loaded = true; L.h('<h2>Amazon orders</h2><div class="card small">Loading Amazon data…</div>'); load().then(function () { if (onPage()) paint(); }); return; }
      if (!A.loaded && L.sheetOn()) { A.loaded = true; load(true).then(function () { if (onPage() && !L.userBusy()) paint(); }); }
      paint();
    }
    function canSet() { var d = D() || {}; return !!(d.manage || d.admin || d.owner || (!L.sheetOn() && L.can('Owner'))); }
    function go(tab) { A.tab = tab; A.msg = ''; A.bad = false; A.sent = ''; paint(); window.scrollTo(0, 0); }
    function paint() {
      if (!onPage()) return;
      var d = D() || {}, ok = ['home', 'make', 'pack', 'hand', 'data'].concat(canSet() ? ['set'] : []);
      if (ok.indexOf(A.tab) < 0) A.tab = 'home';
      var J = JOBS[A.tab], title = J ? J.icon + ' ' + J.title : A.tab === 'data' ? 'Amazon files' : A.tab === 'set' ? 'Amazon orders · Settings' : 'Amazon orders';
      L.h('<div class="amz-head">' + (A.tab !== 'home' ? '<button type="button" class="linkbtn amz-back" id="amzBack">← All jobs</button>' : '') +
        '<h2>' + esc(title) + (d.trial || !L.sheetOn() ? ' <span class="tag amz-trial">TRIAL · only you</span>' : '') + '</h2></div>' +
        (A.msg ? '<div class="note small amz-msg' + (A.bad ? ' amz-msg-bad' : '') + '" id="amzMsg" role="status">' + esc(A.msg) + '</div>' : '') +
        (A.tab !== 'set' ? changedCard() : '') + '<div id="amzBody"></div><input type="file" id="amzFile" accept=".txt,.tsv,.csv,text/plain" hidden>');
      var bk = el('amzBack'); if (bk) bk.onclick = function () { go('home'); };
      ({ home: paintHome, pack: paintPack, hand: paintHand, make: paintMake, data: paintData, set: paintSet })[A.tab]();
      bindReprint();
      bindFiles();
    }
    function body(html) { var b = el('amzBody'); if (b) b.innerHTML = html; return b; }
    function openCam(fn) { if (window.ArmorXCam) window.ArmorXCam.open(function (c) { fn(c); }, { keep: function () { return true; } }); }
    function step(n, done, title, tipKey, inner, cls) { // one numbered step: the circle turns into a tick when it is done
      return '<section class="card amz-step' + (done ? ' amz-done' : '') + (cls ? ' ' + cls : '') + '"><div class="amz-sh"><span class="amz-num">' + (done ? '✓' : n) + '</span><h3>' + title + '</h3>' + (tipKey ? tip(tipKey) : '') + '</div>' + inner + '</section>';
    }
    function bar(n, of) { var p = of ? Math.min(100, Math.round(n * 100 / of)) : 0; return '<div class="amz-bar" aria-hidden="true"><i style="width:' + p + '%"></i></div>'; }
    function party(text, btn) { return '<div class="amz-party" role="status"><span class="amz-party-i">🎉</span><div><b>' + text + '</b>' + (btn || '') + '</div></div>'; }

    // ---- Home: the three jobs ----
    function paintHome() {
      var ps = parcels(), P = pack(), scanned = P.list.filter(function (e) { return !e.bad; }).length, handed = handCount(ps);
      var mk = plan().filter(function (l) { return l.kind === 'make'; }).reduce(function (a, l) { return a + l.qty; }, 0);
      function line(k, ready) { return t0(k) ? (today(k) ? '<span class="amz-okt">✓ File loaded ' + esc(tm(st().got[k])) + '</span> · ' + ready : '<span class="amz-badt">File is not from today</span>') : 'Start with step 1: upload the ' + esc(REP[k][1]) + ' file'; }
      var cards = [
        ['make', line('U', mk + ' net' + (mk === 1 ? '' : 's') + ' to make'), ['Upload the Unshipped file', 'Check the list', 'Send to production']],
        ['pack', line('W', scanned + ' of ' + ps.length + ' scanned'), ['Upload the Waiting for pickup file', 'Scan the shipping labels', 'Print the stickers']],
        ['hand', line('W', handed + ' of ' + ps.length + ' handed over'), ['Same file as Pack', 'Scan each parcel', 'Check nothing is left']]];
      body('<div class="amz-jobs">' + cards.map(function (c) { var J = JOBS[c[0]];
        return '<button type="button" class="amz-job" data-amz-go="' + c[0] + '"><span class="amz-job-i">' + J.icon + '</span><span class="amz-job-t"><span class="amz-when">' + esc(J.when) + '</span><b>' + esc(J.title) + '</b>' +
          '<span class="amz-mini">' + c[2].map(function (s, i) { return '<span><i>' + (i + 1) + '</i>' + esc(s) + '</span>'; }).join('') + '</span><span class="small">' + c[1] + '</span></span><span class="amz-job-go">Open ›</span></button>'; }).join('') + '</div>' +
        '<details class="card amz-how"><summary><b>How this page works</b></summary><ul>' +
          '<li><b>Make window nets</b> (morning): upload the Unshipped file. The app lists the window nets for the ship dates you pick: feet sizes are ready stock, cm sizes come from stock or go to production, custom orders are shown apart. Send makes the work order and prints one label per net.</li>' +
          '<li><b>Pack parcels</b> (afternoon): upload the Waiting for pickup file, print Amazon\'s shipping labels as usual, then scan them in the order they came out of the printer. The stickers print in exactly that order: stick them on one by one.</li>' +
          '<li><b>Hand over</b> (at pickup): scan each parcel as it goes to the courier. Ready custom nets of that order are marked Shipped.</li>' +
          '<li>Files come from Seller Central on <b>any PC</b>: each step 1 says where. Load a newer file any time; nothing is sent twice.</li></ul></details>' +
        '<div class="amz-links"><button type="button" class="linkbtn" data-amz-go="data">Amazon files and data</button>' + (canSet() ? ' · <button type="button" class="linkbtn" data-amz-go="set">Settings</button>' : '') + ' · <a href="#help?q=amazon">Help</a></div>');
      document.querySelectorAll('[data-amz-go]').forEach(function (b) { b.onclick = function () { go(b.dataset.amzGo); }; });
    }

    // ---- Pack: scan the shipping labels in the order they came out of the printer ----
    function paintPack() {
      var P = pack(), ok = P.list.filter(function (e) { return !e.bad; }), mg = L.can('Manager'), ps = parcels();
      var stk = stickers(ok).length, has = !!t0('W'), printed = P.printed && P.printed.n === stk && P.printed.len === P.list.length && stk > 0;
      body(step(1, has && today('W'), 'Upload the Waiting for pickup file', 'AMZFILE', fileTile('W')) +
        step(2, ok.length > 0 && ok.length >= ps.length, 'Scan the shipping labels, in printer order', 'AMZPACK', !has ? '<div class="small muted">Do step 1 first.</div>' :
          '<div class="row"><input id="amzIn" class="amz-in" placeholder="Scan or type the tracking ID" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn" id="amzCam">Camera</button></div>' +
          '<div id="amzFb" class="small" role="status"></div><div class="amz-count"><b>' + ok.length + '</b> scanned · ' + ps.length + ' parcels in the file' + (P.list.length - ok.length ? ' · <span class="amz-badt">' + (P.list.length - ok.length) + ' not found</span>' : '') + '</div>' + bar(ok.length, ps.length) +
          (P.list.length ? '<table class="amz-list"><thead><tr><th>#</th><th>Tracking · order</th><th>Sticker · where the nets are</th><th></th></tr></thead><tbody>' + P.list.map(function (e, i) {
            var p = e.bad ? null : findParcel(e.trk), lines = e.bad ? [] : stickerText(e);
            return '<tr class="' + (e.bad ? 'amz-bad' : '') + '"><td>' + (i + 1) + '</td><td><b>' + esc(e.trk || e.code) + '</b><br><span class="small">' + esc(e.bad ? 'Not in the Waiting for pickup file: load a newer file, or check the label' : e.order + (e.of > 1 ? ' · parcel ' + e.no + ' of ' + e.of : '')) + '</span></td>' +
              '<td class="small">' + (A.edit === i ? '<textarea id="amzEd" rows="4">' + esc(lines.join('\n')) + '</textarea><button type="button" class="btn" id="amzEdOk">Save</button>' : lines.map(esc).join('<br>') + (mg && !e.bad ? ' <button type="button" class="linkbtn" data-amz-ed="' + i + '">Edit</button>' : '') + (!e.bad ? ' <button type="button" class="linkbtn" data-amz-one="' + i + '">Print again</button>' : '')) + (e.text ? '<br><i>edited</i>' : '') + (p ? '<div class="muted">' + esc(where(p)) + '</div>' + (mg && fitCheck(p) ? '<div class="amz-badt">' + esc(fitCheck(p)) + '</div>' : '') : '') + '</td><td><button type="button" class="pop-x" data-amz-x="' + i + '" aria-label="Remove">✕</button></td></tr>';
          }).join('') + '</tbody></table>' : '<div class="small muted">Nothing scanned yet. Start with the first label that came out of the printer.</div>')) +
        step(3, printed, 'Print the stickers', 'AMZPRINT', (printed ? party('All ' + stk + ' sticker' + (stk === 1 ? '' : 's') + ' printed. Stick them on in the same order.', '<div class="row"><button type="button" class="btn" id="amzNew">Start a new batch</button></div>') : '') +
          '<div class="amz-count"><b>' + ok.length + '</b> scanned = <b>' + stk + '</b> sticker' + (stk === 1 ? '' : 's') + '</div>' +
          '<div class="row"><button type="button" class="btn primary amz-big" id="amzPrint" data-n="' + ok.length + '"' + (ok.length && !A.busy ? '' : ' disabled') + '>Print ' + stk + ' sticker' + (stk === 1 ? '' : 's') + '</button><button type="button" class="btn" id="amzA4"' + (ok.length ? '' : ' disabled') + '>A4 packing list</button><button type="button" class="btn" id="amzClr"' + (P.list.length ? '' : ' disabled') + '>Clear scans</button></div>' +
          (has && !today('W') && ok.length ? '<div class="small amz-badt">The file is not from today: check the stickers, or load today\'s file.</div>' : '') + '<div id="amzSure"></div>', 'amz-go'));
      var inp = el('amzIn');
      if (inp) { if (!TOUCH) inp.focus(); inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); packScan(inp.value); inp.value = ''; } }; el('amzCam').onclick = function () { openCam(packScan); }; }
      document.querySelectorAll('[data-amz-x]').forEach(function (b) { b.onclick = function () { P.list.splice(Number(b.dataset.amzX), 1); A.edit = null; L.save(); paint(); }; });
      document.querySelectorAll('[data-amz-ed]').forEach(function (b) { b.onclick = function () { A.edit = Number(b.dataset.amzEd); paint(); }; });
      var eo = el('amzEdOk'); if (eo) eo.onclick = function () { P.list[A.edit].text = el('amzEd').value.trim(); A.edit = null; L.save(); paint(); };
      el('amzPrint').onclick = function () { if (!ok.length) return; L.printNow(stickers(ok), 'S'); P.printed = { n: stk, len: P.list.length, t: L.now() }; recordPrint(ok); paint(); };
      document.querySelectorAll('[data-amz-one]').forEach(function (b) { b.onclick = function () { printOne(P.list[Number(b.dataset.amzOne)]); }; });
      el('amzA4').onclick = function () { packSheet(ok); };
      var nw = el('amzNew'); if (nw) nw.onclick = function () { P.list = []; P.printed = null; L.save(); paint(); };
      el('amzClr').onclick = function () {
        el('amzSure').innerHTML = '<div class="cfm light"><div class="cfm-what">Clear all ' + P.list.length + ' scans?</div><div class="cfm-b"><button type="button" class="btn danger" id="amzClrY">Yes, clear</button><button type="button" class="btn" id="amzClrN">Back</button></div></div>';
        el('amzClrY').onclick = function () { P.list = []; P.printed = null; L.save(); paint(); }; el('amzClrN').onclick = function () { el('amzSure').innerHTML = ''; };
      };
    }
    function packScan(code) {
      var P = pack(), c = norm(code); if (!c) return;
      var at = P.list.map(function (e) { return norm(e.trk || e.code); }).indexOf(c), p = findParcel(c);
      if (p) at = P.list.map(function (e) { return e.trk; }).indexOf(p.trk);
      if (at >= 0) { // already in this batch: offer that one sticker again (the order may have changed since)
        L.beep(false); paint(); fb('Already scanned (#' + (at + 1) + '). Not added again. <button type="button" class="linkbtn" id="amzOneAgain">Print this sticker again</button>', true);
        var ag = el('amzOneAgain'), e0 = P.list[at]; if (ag) ag.onclick = function () { printOne(e0); };
        return;
      }
      if (!p) { P.list.push({ code: c, bad: true, t: L.now() }); L.beep(false); L.save(); paint(); fb(esc(c) + ' is not in the Waiting for pickup file. Load a newer file (step 1), or check the label.', true); return; }
      P.list.push({ trk: p.trk, order: p.order, no: p.no, of: p.of, t: L.now() }); L.beep(true); L.save(); paint();
      fb('#' + P.list.length + ' ' + esc(p.trk) + ' · ' + esc(p.order), false);
    }

    // ---- Hand over: scan each parcel as it goes to the courier ----
    function handCount(ps) { var done = {}; handList().forEach(function (x) { done[norm(x.trk)] = 1; }); return ps.filter(function (p) { return done[norm(p.trk)]; }).length; }
    function paintHand() {
      var list = handList(), ps = parcels(), done = {}, trial = D() && D().trial, has = !!t0('W');
      list.forEach(function (x) { done[norm(x.trk)] = 1; });
      var miss = ps.filter(function (p) { return !done[norm(p.trk)]; }), handed = ps.length - miss.length;
      var y = new Date(Date.now() - 864e5), yd = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0'), pk = {};
      rows('P').forEach(function (r) { pk[norm(r['tracking-id'])] = 1; });
      var notPicked = rows('P').length ? ((D() && D().hand) || []).filter(function (x) { return x.day === yd && x.trk && !pk[norm(x.trk)]; }) : [];
      body(step(1, has && today('W'), 'Upload the Waiting for pickup file', 'AMZFILE', '<div class="small muted">The same file as Pack: if Pack loaded it today, this is done.</div>' + fileTile('W')) +
        step(2, ps.length > 0 && !miss.length, 'Scan each parcel as it goes to the courier', 'AMZHAND', (trial ? '<div class="small">Trial: nothing is marked Shipped.</div>' : '') +
          '<div class="row"><input id="amzHIn" class="amz-in" placeholder="Scan the shipping label" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn" id="amzHCam">Camera</button></div><div id="amzFb" class="small" role="status"></div>' +
          '<div class="amz-count"><b>' + handed + '</b> of <b>' + ps.length + '</b> handed over' + (list.length - handed > 0 ? ' · ' + (list.length - handed) + ' other scan' + (list.length - handed > 1 ? 's' : '') : '') + '</div>' + bar(handed, ps.length) +
          (list.length ? '<details class="amz-hist"' + (list.length <= 5 ? ' open' : '') + '><summary>Scanned today (' + list.length + ')</summary><table class="amz-list"><tbody>' + list.map(function (x) { var known = ps.some(function (p) { return norm(p.trk) === norm(x.trk); }) || !x.trk; return '<tr class="' + (known ? '' : 'amz-bad') + '"><td>' + esc(L.fmtT(x.t)) + '</td><td><b>' + esc(x.trk) + '</b> ' + esc(x.order || (known ? '' : 'not in the file')) + (x.nets ? '<br><span class="small">Shipped: ' + x.nets.split(',').length + ' net(s)</span>' : '') + '</td><td><button type="button" class="btn" data-amz-un="' + esc(x.id) + '">Undo</button></td></tr>'; }).join('') + '</tbody></table></details>' : '')) +
        step(3, ps.length > 0 && !miss.length, 'Check nothing is left', 'AMZCHECK',
          (ps.length && !miss.length ? party('All ' + ps.length + ' parcels handed over.') : miss.length ? '<details' + (handed ? ' open' : '') + '><summary><b>Not handed over yet: ' + miss.length + '</b></summary>' + miss.map(function (p) { return '<div class="small">' + esc(p.trk) + ' · ' + esc(p.order) + '</div>'; }).join('') + '</details>' : '<div class="small muted">No parcels in the file.</div>') +
          (notPicked.length ? '<div class="amz-warn amz-pad"><b>Handed over yesterday, but not in Amazon\'s Picked up file:</b>' + notPicked.map(function (x) { return '<div>' + esc(x.trk) + ' · ' + esc(x.order) + '</div>'; }).join('') + '</div>' : '') +
          '<details class="amz-opt"><summary>Next morning (optional): check yesterday\'s pickup</summary><div class="small">Upload Amazon\'s Picked up file: the app shows any parcel that was handed over but Amazon did not pick up.</div>' + fileTile('P') + '</details>'));
      var inp = el('amzHIn'); if (!TOUCH) inp.focus();
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); handScan(inp.value); inp.value = ''; } };
      el('amzHCam').onclick = function () { openCam(handScan); };
      document.querySelectorAll('[data-amz-un]').forEach(function (b) { b.onclick = function () { handUndo(b.dataset.amzUn); }; });
    }
    function fb(msg, bad) { var f = el('amzFb'); if (f) { f.innerHTML = msg; f.className = 'small ' + (bad ? 'amz-badt' : 'amz-okt'); } }
    function packSheet(list) { // A4 packing list in scan order: what goes into each parcel
      var d = document.createElement('div');
      d.innerHTML = '<div class="sheet"><h3>Packing list · ' + esc(new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) + ' · ' + list.length + ' parcels</h3><table><thead><tr><th>✓</th><th>#</th><th>Tracking</th><th>Order</th><th>Items</th></tr></thead><tbody>' +
        list.map(function (e, i) { return '<tr><td>☐</td><td>' + (i + 1) + '</td><td>' + esc(e.trk) + '</td><td>' + esc(e.order) + (e.of > 1 ? '<br>parcel ' + e.no + '/' + e.of : '') + '</td><td>' + stickerText(e).map(esc).join('<br>') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      L.printLabels([d.firstChild], 'A4P');
    }
    function handDay() { var t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
    function handList() { // today's hand overs: from the sheet, plus scans on this phone not sent yet
      var s = S(), today = handDay(), got = {}, out = [];
      ((D() && D().hand) || []).forEach(function (x) { if (x.day === today) { got[x.id] = 1; out.push(x); } });
      (s.amzHand || []).forEach(function (x) { if (x.day === today && !got[x.id] && !x.undone) out.push(x); });
      var gone = {}; (s.amzHand || []).forEach(function (x) { if (x.undone) gone[x.id] = 1; });
      return out.filter(function (x) { return !gone[x.id]; }).sort(function (a, b) { return a.t < b.t ? 1 : -1; });
    }
    function handScan(code) {
      var c = norm(code); if (!c) return;
      var p = findParcel(c), trk = p ? p.trk : c;
      if (handList().some(function (x) { return norm(x.trk) === norm(trk); })) { L.beep(false); paint(); fb('Already handed over.', true); return; }
      var ev = { id: L.newId(), type: 'AMZHAND', trk: trk, order: p ? p.order : '', t: L.now() }, s = S();
      s.amzHand = (s.amzHand || []).filter(function (x) { return Date.now() - new Date(x.t).getTime() < 3 * 864e5; });
      s.amzHand.push({ id: ev.id, trk: trk, order: ev.order, t: ev.t, day: handDay() });
      L.queue(ev); L.beep(!!p); L.save(); paint();
      fb(p ? 'Handed over: ' + esc(p.trk) + ' · ' + esc(p.order) : esc(c) + ' is not in the Waiting for pickup file. Saved anyway.', !p);
    }
    function handUndo(id) {
      var s = S(), x = (s.amzHand || []).filter(function (y) { return y.id === id; })[0];
      if (x) x.undone = true; else (s.amzHand = s.amzHand || []).push({ id: id, undone: true, t: L.now(), day: handDay() });
      if (D() && D().hand) D().hand = D().hand.filter(function (y) { return y.id !== id; });
      L.queue({ type: 'AMZUNHAND', undoes: id }); L.save(); paint(); fb('Taken back.', false);
    }

    // ---- Make: window nets for the chosen ship dates ----
    function plan() {
      var d = D() || {}, sent = {}, stock = d.check && d.stock ? JSON.parse(JSON.stringify(d.stock)) : null, out = [];
      (d.sent || []).forEach(function (x) { sent[x.order + '|' + x.item] = x.wo; });
      rows('U').forEach(function (r) {
        var k = sku(r.sku); if (!k) return;
        var c = custom(r['order-id']), q = Number(r['quantity-to-ship'] || r['quantity-purchased']) || 0, ln = { order: r['order-id'], item: r['order-item-id'], sku: r.sku, k: k, qty: q, day: day(r['promise-date']), late: /true|yes/i.test(r['verge-of-lateshipment'] || '') };
        if (q < 1) return;
        if (sent[ln.order + '|' + ln.item]) { ln.kind = 'sent'; ln.wo = sent[ln.order + '|' + ln.item]; ln.say = 'Sent ' + ln.wo; }
        else if (c) { ln.kind = 'custom'; ln.say = /hold/i.test(c.prod) ? 'Custom (Hold)' : 'Custom'; }
        else if (k.feet) { ln.kind = 'feet'; ln.say = 'Ready stock'; }
        else { ln.kind = 'make'; ln.say = 'Make'; }
        out.push(ln);
      });
      out.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : a.order < b.order ? -1 : 1; });
      if (L.racksOn()) { // window racks live (phase 2): the app's own stock, not the Inventory(CM) sheet. Rack boxes and the top count;
        var free = {};   // nets already on an open pick list are not free. Earliest ship date takes the stock first. Feet without stock stay ready stock.
        out.forEach(function (ln) {
          if (ln.kind !== 'make' && ln.kind !== 'feet') return; var r = L.winStock(ln.k); if (!r) return;
          if (free[r.id] == null) free[r.id] = r.free;
          if (free[r.id] >= ln.qty) { free[r.id] -= ln.qty; ln.kind = 'stock'; ln.say = 'From stock · ' + r.where; ln.net = r.id; }
        });
        return out;
      }
      if (stock) out.forEach(function (ln) { // earliest ship date takes the stock first
        if (ln.kind !== 'make') return; var key = ln.k.size + '-' + ln.k.c2, have = stock[key] || 0;
        if (have >= ln.qty) { stock[key] = have - ln.qty; ln.kind = 'stock'; ln.say = 'From stock'; }
      });
      return out;
    }
    function paintMake() {
      var d = D() || {}, all = plan(), days = [], mg = d.manage || (!L.sheetOn() && L.can('Owner')), has = !!t0('U');
      all.forEach(function (l) { if (days.indexOf(l.day) < 0) days.push(l.day); });
      if (!A.days) { A.days = {}; if (days[0] != null) A.days[days[0]] = 1; }
      var list = all.filter(function (l) { return A.days[l.day]; }), alerts = (d.sent || []).filter(function (x) { return custom(x.order); });
      var tick = list.filter(function (l) { return (l.kind === 'make' || l.kind === 'stock') && !A.untick[l.order + '|' + l.item] && (l.kind === 'make' || A.tickStock && A.tickStock[l.order + '|' + l.item]); });
      var nets = tick.reduce(function (a, l) { return a + l.qty; }, 0), cnt = function (k) { return list.filter(function (l) { return l.kind === k; }).reduce(function (a, l) { return a + l.qty; }, 0); };
      var chip = function (k, n, label) { return n ? '<span class="amz-pill amz-p-' + k + '"><b>' + n + '</b> ' + label + '</span>' : ''; };
      body(step(1, has && today('U'), 'Upload the Unshipped orders file', 'AMZFILE', fileTile('U')) +
        step(2, has && !!list.length && !cnt('make'), 'Check the list', 'AMZMAKE', !has ? '<div class="small muted">Do step 1 first.</div>' :
          (alerts.length ? '<div class="amz-warn amz-pad"><b>Changed to custom after sending</b>' + alerts.map(function (x) { return '<div>' + esc(x.order) + ' was sent in <b>' + esc(x.wo) + '</b> as ' + esc(x.sku) + ', but is now in the custom order sheet. Take its net out on Work orders.</div>'; }).join('') + '</div>' : '') +
          '<div class="small"><b>Ship dates</b></div><div class="chips">' + days.map(function (x) { return '<button type="button" class="chip' + (A.days[x] ? ' on' : '') + '" data-amz-day="' + esc(x) + '">' + esc(dayText(x)) + '</button>'; }).join('') + (days.length > 1 ? '<button type="button" class="chip" data-amz-day="*">All</button>' : '') + '</div>' +
          (L.racksOn() ? '<div class="small">Checked against the stock on the racks and on top. Only what is not in stock goes to production.</div>' : mg ? '<div class="amz-switch small"><b>Cm sizes:</b> <span class="chips"><button type="button" class="chip' + (d.check ? ' on' : '') + '" data-amz-chk="1">Check stock</button><button type="button" class="chip' + (d.check ? '' : ' on') + '" data-amz-chk="0">Send all cm sizes to production</button></span>' + (d.checkBy ? ' <span class="muted">set by ' + esc(d.checkBy) + ', ' + esc(L.fmtT(d.checkAt)) + '</span>' : '') + '</div>' : '<div class="small">' + (d.check ? 'Cm sizes: checked against stock.' : 'Cm sizes: all go to production.') + '</div>') +
          (d.check && d.stockErr && !L.racksOn() ? '<div class="small amz-badt">' + esc(d.stockErr) + '</div>' : '') +
          '<div class="amz-pills">' + chip('make', cnt('make'), 'to make') + chip('stock', cnt('stock'), 'from stock') + chip('feet', cnt('feet'), 'ready stock (feet)') + chip('custom', cnt('custom'), 'custom') + chip('sent', cnt('sent'), 'already sent') + '</div>' +
          (list.length ? '<table class="amz-list"><thead><tr><th></th><th>Ship</th><th>Net · order</th><th>Qty</th><th>What</th></tr></thead><tbody>' + list.map(function (l) {
            var k = l.order + '|' + l.item, can = l.kind === 'make' || l.kind === 'stock', on = can && !A.untick[k] && (l.kind === 'make' || (A.tickStock && A.tickStock[k]));
            return '<tr class="amz-k-' + l.kind + '"><td>' + (can ? '<input type="checkbox" data-amz-t="' + esc(k) + '" data-kind="' + l.kind + '"' + (on ? ' checked' : '') + '>' : '') + '</td><td>' + esc(dayText(l.day)) + (l.late ? ' <b>late</b>' : '') + '</td><td><b>' + esc(l.k.size + (l.k.feet ? ' ft' : ' cm') + ' ' + l.k.col) + '</b><br><span class="small muted">' + esc(l.order) + '</span></td><td>' + l.qty + '</td><td>' + esc(l.say) + '</td></tr>';
          }).join('') + '</tbody></table>' : '<div class="small muted">No window nets for these dates.</div>')) +
        step(3, !!A.sent && !nets, 'Send to production', 'AMZSEND', (A.sent ? party(esc(A.sent) + ' Labels are printing.') : '') +
          '<div class="row"><button type="button" class="btn primary amz-big" id="amzSend" data-n="' + nets + '"' + (nets && has && !A.busy ? '' : ' disabled') + '>Send ' + nets + ' net' + (nets === 1 ? '' : 's') + ' to production and print labels</button><button type="button" class="btn" id="amzCut"' + (nets ? '' : ' disabled') + '>A4 cutting list</button>' +
            (L.racksOn() && L.can('Manager') && cnt('stock') ? '<button type="button" class="btn" id="amzPick">Add ' + cnt('stock') + ' from stock to a pick list</button>' : '') + '</div>' +
          (has && !today('U') && nets ? '<div class="small amz-badt">The file is not from today: load today\'s file first to be sure.</div>' : '') + '<div id="amzSure"></div>' + historyHtml(), 'amz-go'));
      document.querySelectorAll('[data-amz-day]').forEach(function (b) { b.onclick = function () { var x = b.dataset.amzDay; if (x === '*') { A.days = {}; days.forEach(function (y) { A.days[y] = 1; }); } else if (A.days[x]) delete A.days[x]; else A.days[x] = 1; paint(); }; });
      document.querySelectorAll('[data-amz-t]').forEach(function (b) { b.onchange = function () { var k = b.dataset.amzT; if (b.dataset.kind === 'stock') { A.tickStock = A.tickStock || {}; if (b.checked) { A.tickStock[k] = 1; delete A.untick[k]; } else delete A.tickStock[k]; } else if (b.checked) delete A.untick[k]; else A.untick[k] = 1; paint(); }; });
      document.querySelectorAll('[data-amz-chk]').forEach(function (b) { b.onclick = function () { setCheck(b.dataset.amzChk === '1'); }; });
      el('amzCut').onclick = function () { cutSheet(tick); };
      var pk = el('amzPick'); if (pk) pk.onclick = function () { // one tap: the From stock lines of these dates go into a new pick list (the manager checks it, then Final)
        var by = {}; list.forEach(function (l) { if (l.kind === 'stock') by[l.sku] = (by[l.sku] || 0) + l.qty; });
        L.toPick(Object.keys(by).map(function (k) { return k + ' ' + by[k]; }).join('\n'));
      };
      el('amzSend').onclick = function () { askSend(tick); };
    }
    function askSend(lines) {
      if (!t0('U') || !lines.length) return;
      var n = lines.reduce(function (a, l) { return a + l.qty; }, 0), b = el('amzSure');
      b.innerHTML = '<div class="cfm light"><div class="cfm-what">Send <b>' + n + ' window net' + (n > 1 ? 's' : '') + '</b> (cm) to production: ' + esc(byColour(lines)) + '. One label per net.' + (D() && D().trial ? ' <b>TRIAL</b>: only you see this work order.' : '') + '</div><div class="cfm-b"><button type="button" class="btn primary" id="amzSendY">Yes, send and print</button><button type="button" class="btn" id="amzSendN">Back</button></div></div>';
      el('amzSendN').onclick = function () { b.innerHTML = ''; };
      el('amzSendY').onclick = function () { send(lines); };
    }
    function historyHtml() {
      var d = D() || {}, by = {}, order = [];
      (d.sent || []).forEach(function (x) { if (!by[x.wo]) { by[x.wo] = { wo: x.wo, t: x.t, by: x.by, nets: 0, orders: {} }; order.push(x.wo); } by[x.wo].nets += x.qty; by[x.wo].orders[x.order] = 1; });
      if (!order.length) return '';
      return '<details class="amz-hist"><summary>Sent before (' + order.length + ')</summary>' + order.reverse().map(function (k) { var x = by[k]; return '<div class="small"><b>' + esc(x.wo) + '</b> · ' + esc(L.fmtT(x.t)) + ' · ' + esc(L.wname(x.by)) + ' · ' + x.nets + ' nets, ' + Object.keys(x.orders).length + ' orders</div>'; }).join('') +
        '<div class="small muted">To undo a send, delete that work order on Work orders: its lines come back here.</div></details>';
    }
    function setCheck(on) {
      L.sheetCall({ action: 'amzcheck', on: on }).then(function (r) { A.msg = r.ok ? (on ? 'Cm sizes are now checked against stock.' : 'All cm sizes now go to production.') : (r.error || 'Not changed.'); return load(true); }).then(paint).catch(function () { A.msg = 'No internet: not changed.'; paint(); });
    }
    function byColour(lines) { var c = {}; lines.forEach(function (l) { c[l.k.col] = (c[l.k.col] || 0) + l.qty; }); return Object.keys(c).map(function (k) { return c[k] + ' ' + k; }).join(', '); }
    function send(lines) {
      var pick = lines.map(function (l) { return { order: l.order, item: l.item }; }), key = JSON.stringify(pick), s = S();
      if (!s.amzReq || s.amzReq.key !== key) s.amzReq = { key: key, req: 'AQ-' + L.newId() }; // sent twice (answer lost): made once
      A.busy = true; A.msg = 'Sending to production…'; paint();
      L.sheetCall({ action: 'amzsend', req: s.amzReq.req, station: (s.settings && s.settings.station) || '', lines: pick }).then(function (r) {
        A.busy = false;
        if (!r.ok) { A.msg = r.error || 'Not sent.'; paint(); return; }
        s.amzReq = null;
        var made = (r.orders || []).map(function (o) { return L.cusTake(o); }); L.save();
        A.sent = made.length ? 'Sent ' + made.reduce(function (a, o) { return a + o.qty; }, 0) + ' nets to production as ' + made.map(function (o) { return o.id; }).join(', ') + '.' : '';
        A.msg = (made.length ? 'Sent as ' + made.map(function (o) { return o.id; }).join(', ') + ': ' + made.reduce(function (a, o) { return a + o.qty; }, 0) + ' labels.' : 'Nothing sent.') + ((r.refused || []).length ? ' Not sent: ' + r.refused.map(function (x) { return x.order + ' (' + x.why + ')'; }).join('; ') : '');
        if (made.length) L.woPrintMany(made);
        return load(true).then(paint);
      }).catch(function () { A.busy = false; A.msg = 'No internet: nothing was sent.'; paint(); });
    }
    function cutSheet(lines) { // A4 cutting list: per colour, sizes in order, with the velcro roll
      var g = {}; lines.forEach(function (l) { var k = l.k.col + '|' + l.k.size; if (!g[k]) g[k] = { col: l.k.col, k: l.k, qty: 0, days: {} }; g[k].qty += l.qty; g[k].days[l.day] = 1; });
      var list = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return a.col < b.col ? -1 : a.col > b.col ? 1 : a.k.h - b.k.h || a.k.w - b.k.w; });
      var d = document.createElement('div'), n = lines.reduce(function (a, l) { return a + l.qty; }, 0);
      d.innerHTML = '<div class="sheet"><h3>Window cutting list · ' + n + ' nets (cm) · ' + esc(Object.keys(A.days || {}).map(dayText).join(', ')) + '</h3><table><thead><tr><th>✓</th><th>Colour</th><th>Size (cm)</th><th>Qty</th><th>Velcro roll (mm)</th><th>Ship</th></tr></thead><tbody>' +
        list.map(function (x) { return '<tr><td>☐</td><td>' + esc(x.col) + '</td><td><b>' + esc(x.k.size) + '</b></td><td><b>' + x.qty + '</b></td><td>' + Math.round(((x.k.h + x.k.w) * 2 + 13) * 10) + '</td><td>' + esc(Object.keys(x.days).map(dayText).join(', ')) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      L.printLabels([d.firstChild], 'A4P');
    }

    // ---- View data: search the Amazon rows ----
    function paintData() {
      var q = A.q.trim().toUpperCase(), sets = [['W', 'Waiting for pickup'], ['U', 'Unshipped'], ['P', 'Picked up (yesterday)']], g = (st().got || {});
      body('<div class="amz-files">' + ['W', 'U', 'P'].map(function (k) { return '<section class="card"><h3>' + esc(REP[k][1]) + '</h3>' + fileTile(k) + '</section>'; }).join('') + '</div><div class="card"><input id="amzQ" class="amz-in" placeholder="Search order, tracking ID or SKU" value="' + esc(A.q) + '"></div>' + sets.map(function (s) {
        var r = (D() && D().reports && D().reports[s[0]]) || { cols: [], rows: [] }, hit = r.rows.filter(function (a) { return !q || a.join(' ').toUpperCase().indexOf(q) >= 0; });
        return '<details class="card"' + (q && hit.length ? ' open' : '') + '><summary><b>' + s[1] + '</b> · ' + r.rows.length + ' rows' + (g[s[0]] ? ' · ' + esc(L.fmtT(g[s[0]])) : '') + (q ? ' · ' + hit.length + ' found' : '') + '</summary><div class="amz-scroll"><table class="amz-list small"><thead><tr>' + r.cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          hit.slice(0, 200).map(function (a) { return '<tr>' + a.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></details>';
      }).join(''));
      bindFiles(); var i = el('amzQ'); i.oninput = function () { A.q = i.value; var p = i.selectionStart; paintData(); var j = el('amzQ'); j.focus(); j.setSelectionRange(p, p); };
    }

    // ---- Settings: who sees the page (owner), stock sheet (admin), who else may use it (managers) ----
    function paintSet() {
      var d = D() || {};
      body((d.owner ? '<div class="card"><h3>Who sees Amazon orders</h3><div class="chips">' + [['trial', 'Trial: only me'], ['managers', 'Managers (+ people they choose)'], ['everyone', 'Everyone']].map(function (m) { return '<button type="button" class="chip' + (d.mode === m[0] ? ' on' : '') + '" data-amz-mode="' + m[0] + '">' + m[1] + '</button>'; }).join('') + '</div>' +
          '<div class="small">Trial: work orders and labels from this page are yours only (labels say TRIAL), hand over marks nothing Shipped and the order sheet is not written. Delete the trial data before you open it to the team.</div>' +
          '<div class="row"><button type="button" class="btn danger" id="amzDel">Delete trial data</button></div></div>' : '') +
        (d.admin && !L.racksOn() ? '<div class="card"><h3>Window stock sheet (cm)</h3><div class="small">Used when Make is set to Check stock. Sizes down column A, colours BK WH GR CR across.</div><div class="row" style="align-items:flex-end"><label class="f" style="flex:1 1 300px">Sheet link<input id="amzStk" placeholder="' + (d.stockSet ? 'set (paste a new link to change)' : 'https://docs.google.com/spreadsheets/d/…') + '"></label><label class="f">Tab<input id="amzStkT" value="' + esc(d.stockTab || 'Inventory(CM)') + '"></label><button type="button" class="btn" id="amzStkGo">Save</button></div></div>' : '') +
        (d.manage && !d.trial ? '<div class="card"><h3>Give Amazon orders to a person</h3><div class="row" style="align-items:flex-end"><label class="f">Employee number<input id="amzRid" placeholder="EMP-78"></label><button type="button" class="btn" id="amzRon">Give</button></div>' +
          ((d.rights || []).length ? d.rights.map(function (id) { return '<div class="small">' + esc(L.wname(id)) + ' (' + esc(id) + ') <button type="button" class="linkbtn" data-amz-roff="' + esc(id) + '">Take back</button></div>'; }).join('') : '<div class="small muted">Managers have it. Nobody else yet.</div>') + '</div>' : '') +
        '<div id="amzSure"></div>');
      function act(body0, ok) { L.sheetCall(body0).then(function (r) { A.msg = r.ok ? ok(r) : (r.error || 'Not changed.'); return load(true); }).then(paint).catch(function () { A.msg = 'No internet: not changed.'; paint(); }); }
      document.querySelectorAll('[data-amz-mode]').forEach(function (b) { b.onclick = function () { act({ action: 'amzset', mode: b.dataset.amzMode }, function (r) { return 'Amazon orders: ' + r.mode + '.'; }); }; });
      var k = el('amzKey'); if (k) k.onclick = function () { act({ action: 'amzset', newKey: true }, function () { return 'New key made. Give it to the office PC.'; }); };
      var dl = el('amzDel'); if (dl) dl.onclick = function () {
        el('amzSure').innerHTML = '<div class="cfm light"><div class="cfm-what">Delete every trial work order (labels stop working), trial send and hand over?</div><div class="cfm-b"><button type="button" class="btn danger" id="amzDelY">Yes, delete</button><button type="button" class="btn" id="amzDelN">Back</button></div></div>';
        el('amzDelN').onclick = function () { el('amzSure').innerHTML = ''; };
        el('amzDelY').onclick = function () { act({ action: 'amztrialdel' }, function (r) { var os = S().wo && S().wo.orders; if (os) Object.keys(os).forEach(function (id) { if (os[id].custom && os[id].custom.trial) delete os[id]; }); S().amzHand = []; L.save(); return 'Trial data deleted (' + r.orders + ' work orders).'; }); };
      };
      var sg = el('amzStkGo'); if (sg) sg.onclick = function () { act({ action: 'amzstock', id: el('amzStk').value.trim(), tab: el('amzStkT').value.trim() }, function (r) { return r.sizes != null ? 'Stock sheet saved: ' + r.sizes + ' sizes and colours.' : 'Stock sheet removed.'; }); };
      var ro = el('amzRon'); if (ro) ro.onclick = function () { act({ action: 'amzright', id: el('amzRid').value.trim(), on: true }, function () { return 'Given.'; }); };
      document.querySelectorAll('[data-amz-roff]').forEach(function (b) { b.onclick = function () { act({ action: 'amzright', id: b.dataset.amzRoff, on: false }, function () { return 'Taken back.'; }); }; });
    }

    return { view: view, parseFile: parseFile, stickerLines: stickerLines, fitCheck: fitCheck, plan: plan, changed: function () { return L.can('Manager') ? changed() : []; }, refresh: function () { return load(true); } };
  };
})();
