/* ArmorX Inventory: Amazon orders page (owner 13 Dec 2026, needs Code.gs version 23).
   Replaces the packing sticker Excel (Shipment Order Label V.7 + Word labels) and the window part of the Inventory Check Tool.
   Built hidden: the Google Sheet script decides who sees it (Trial = the Owner only), and refuses everyone else.
   - Refresh: the office PC sends Amazon's reports; green = up to date (20 minutes). Print and Send work only when green.
   - Pack: scan the shipping labels in printer order, print one sticker per parcel in exactly that order, A4 packing list.
   - Hand over: scan each parcel at pickup; custom nets ready for that order are marked Shipped (not in Trial).
   - Make: window nets for the chosen ship dates: custom, ready stock (feet), from stock or make (cm); send to production + labels.
   Text on screen stays short and plain. Solid black on paper. */
(function () {
  'use strict';
  var FRESH_MIN = 20, PC_WAIT_S = 75, TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  // only these columns are kept from an Amazon file (same as the sheet): never the buyer's name, phone, e-mail or address
  var COLS = {
    WAITING_FOR_PICKUP: ['order-id', 'tracking-id', 'expected-ship-date', 'sku', 'quantity-purchased', 'package-identifier', 'pickup-slot', 'order-item-id', 'verge-of-cancellation', 'verge-of-lateshipment'],
    UNSHIPPED: ['order-id', 'order-item-id', 'purchase-date', 'promise-date', 'sku', 'quantity-purchased', 'quantity-to-ship', 'ship-service-level', 'is-prime', 'fulfilled-by', 'verge-of-cancellation', 'verge-of-lateshipment'],
    PICKED_UP: ['order-id', 'tracking-id', 'picked-up-date', 'sku', 'quantity-purchased', 'current-shipment-status']
  };
  var SC = 'https://sellercentral.amazon.in/order-reports-and-feeds/reports/'; // where the team downloads each report (links from the old Excel tools)
  var COLOUR = { BK: 'Black', WH: 'White', GR: 'Grey', CR: 'Cream', YW: 'Yellow' };

  window.ArmorXAmazon = function (L) {
    var esc = L.esc, A = { tab: 'pack', days: null, untick: {}, msg: '', busy: false, poll: null, q: '', edit: null, wantAt: 0 };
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

    // ---------- freshness ----------
    // each tab is green on its own report (version 24): Make = Unshipped (office PC or a file), Pack and Hand over = Waiting for pickup (a file)
    var REP = { W: ['WAITING_FOR_PICKUP', 'Easy Ship Waiting for pickup', SC + 'easyship', 'Seller Central → Reports → Order reports → Easy Ship → Waiting for pickup → Download'],
      U: ['UNSHIPPED', 'Unshipped orders', SC + 'unshippedOrders', 'Seller Central → Reports → Order reports → Unshipped orders → Request → Download'],
      P: ['PICKED_UP', 'Easy Ship Picked up (yesterday)', SC + 'easyship', 'Seller Central → Reports → Order reports → Easy Ship → Picked up → Download'] };
    function st() { var x = (D() && D().state) || {}; x.got = x.got || {}; x.by = x.by || {}; x.failR = x.failR || {}; x.rows = x.rows || {}; return x; }
    function tabRep() { return A.tab === 'make' ? 'U' : A.tab === 'pack' || A.tab === 'hand' ? 'W' : ''; }
    function t0(k) { var g = st().got[k]; return g ? new Date(g).getTime() : 0; }
    function wantT() { return st().want ? new Date(st().want).getTime() : 0; }
    function fresh(k) { k = k || tabRep() || 'U'; var at = t0(k); return !!at && Date.now() - at < FRESH_MIN * 6e4 && (k !== 'U' || at > wantT()); }
    function failNow(k) { var f = st().failR[k]; return f && f.want === st().want ? f : null; }
    function waiting() { var w = wantT(); return !!w && t0('U') <= w && Date.now() - w < 15 * 6e4 && !failNow('U'); } // the office PC is getting Unshipped
    function pcQuiet() { var w = A.wantAt || wantT(), seen = st().seen ? new Date(st().seen).getTime() : 0; return waiting() && Date.now() - w > PC_WAIT_S * 1000 && Date.now() - seen > 60000; }
    function fromText(k) { return tm(st().got[k]) + (st().by[k] ? ' · ' + esc(st().by[k] === 'Office PC' ? 'office PC' : st().by[k]) : ''); }
    function statusHtml() {
      var k = tabRep(), cls, txt, btn = '';
      if (!L.sheetOn()) { cls = 'amz-grey'; txt = 'Not connected to the Google Sheet.'; }
      else if (k === 'W') {
        if (fresh('W')) { cls = 'amz-ok'; txt = '✓ Waiting for pickup up to date · ' + fromText('W'); }
        else { cls = 'amz-wait'; txt = (t0('W') ? 'Waiting for pickup is from ' + esc(L.fmtT(st().got.W)) + '. ' : '') + 'Download the Easy Ship Waiting for pickup file and load it.'; }
        btn = '<button type="button" class="btn' + (fresh('W') ? '' : ' primary') + '" data-amz-load="W">Load Waiting for pickup file</button>';
      } else {
        var f = failNow('U');
        if (f && !fresh('U')) { cls = 'amz-red'; txt = 'Office PC could not get Unshipped orders: ' + esc(f.why || 'error') + '. Load the Unshipped file instead.'; }
        else if (pcQuiet()) { cls = 'amz-red'; txt = 'Office PC is not answering. Download the Unshipped orders file and load it.'; }
        else if (waiting() || A.busy === 'refresh') { cls = 'amz-wait'; txt = 'Getting Unshipped orders from the office PC, about 1 minute…'; }
        else if (fresh('U')) { cls = 'amz-ok'; txt = '✓ Unshipped orders up to date · ' + fromText('U'); }
        else { cls = 'amz-grey'; txt = t0('U') ? 'Unshipped orders are from ' + esc(L.fmtT(st().got.U)) + '. Tap Refresh before sending.' : 'No Unshipped orders yet. Tap Refresh.'; }
        btn = '<button type="button" class="btn primary" id="amzRef"' + (waiting() || A.busy ? ' disabled' : '') + '>Refresh Amazon data</button>' + (f || pcQuiet() ? '<button type="button" class="btn" data-amz-load="U">Load Unshipped file</button>' : '');
      }
      return '<div class="amz-status ' + cls + '" id="amzSt"><span>' + txt + '</span><span class="amz-sb">' + btn + '</span></div>';
    }
    function filesHtml() { // every report can be loaded by hand from any PC (owner 13 Dec 2026): where to get it, when it last came in, who brought it
      var k = tabRep();
      return '<details class="card amz-files"' + (A.filesOpen ? ' open' : '') + '><summary><b>Amazon files</b> <span class="small muted">load any report by hand, from any PC</span></summary>' +
        ['W', 'U', 'P'].map(function (r) {
          var R = REP[r];
          return '<div class="amz-frow"><div><b>' + esc(R[1]) + '</b>' + (r === k ? ' <span class="small">(this tab)</span>' : '') + '<div class="small">' + (t0(r) ? 'Last: ' + esc(L.fmtT(st().got[r])) + (st().by[r] ? ' · ' + esc(st().by[r]) : '') + (st().rows[r] != null ? ' · ' + st().rows[r] + ' rows' : '') : 'Not loaded yet') + '</div>' +
            '<div class="small muted"><a href="' + R[2] + '" target="_blank" rel="noopener">' + esc(R[3]) + '</a></div></div><button type="button" class="btn" data-amz-load="' + r + '">Load file</button></div>';
        }).join('') + '<div class="small muted">Only order numbers, tracking IDs, SKUs, quantities and dates are kept from a file; names, phones and addresses never leave this computer.</div></details>' +
        '<input type="file" id="amzFile" accept=".txt,.tsv,.csv,text/plain" hidden>';
    }
    function load(quiet) { // the Amazon data from the sheet
      if (!L.sheetOn()) return Promise.resolve(false);
      return fetch(L.sheetUrl() + '?t=' + encodeURIComponent(S().auth.t) + '&amz=1').then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) { if (!quiet) A.msg = d.error || 'Could not read the Amazon data.'; return false; }
        S().amzData = d; L.save(); return true;
      }).catch(function () { if (!quiet) A.msg = 'No internet: showing the last Amazon data on this phone.'; return false; });
    }
    function refresh() {
      if (!L.sheetOn()) return;
      A.busy = 'refresh'; A.msg = ''; paint();
      L.sheetCall({ action: 'amzrefresh' }).then(function (r) {
        A.busy = false;
        if (!r.ok) { A.msg = r.error || 'Could not ask for Amazon data.'; paint(); return; }
        A.wantAt = Date.now(); var d = D() || { reports: {} }; d.state = r.state; S().amzData = d; L.save(); paint(); watch();
      }).catch(function () { A.busy = false; A.msg = 'No internet. Refresh needs the internet.'; paint(); });
    }
    function watch() { // ask the sheet every 5 s until the new data is in (or it failed)
      clearTimeout(A.poll);
      A.poll = setTimeout(function () {
        load(true).then(function () { if (onPage() && !L.userBusy()) paint(); else if (onPage()) paintStatus(); if (waiting()) watch(); });
      }, 5000);
    }
    function paintStatus() { var x = el('amzSt'); if (x) { x.outerHTML = statusHtml(); bindStatus(); } gate(); }
    function gate() { [['amzPrint', 'W'], ['amzSend', 'U']].forEach(function (g) { var b = el(g[0]); if (b) b.disabled = !(Number(b.dataset.n) && fresh(g[1]) && !A.busy); }); } // Print needs Waiting for pickup green, Send needs Unshipped green
    setInterval(function () { if (onPage() && L.sheetOn()) paintStatus(); }, 30000); // green turns grey after 20 minutes
    function bindStatus() {
      var b = el('amzRef'); if (b) b.onclick = refresh;
      document.querySelectorAll('[data-amz-load]').forEach(function (x) { x.onclick = function () { A.want = x.dataset.amzLoad; var f = el('amzFile'); if (f) f.click(); }; });
      var f = el('amzFile'); if (f) f.onchange = function () { if (f.files[0]) loadFile(f.files[0], A.want); f.value = ''; };
    }
    // backup: the Amazon report file downloaded by hand (tab-separated text or CSV)
    function parseFile(text, want) { // want: the report the person chose (W, U, P); the columns must fit it
      var lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(function (x) { return x.trim(); }); if (lines.length < 1) return null;
      var tab = lines[0].indexOf('\t') >= 0, split = tab ? function (l) { return l.split('\t'); } : function (l) { var out = [], cur = '', q = false; for (var i = 0; i < l.length; i++) { var c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
      var hdr = split(lines[0]).map(function (x) { return x.trim().toLowerCase(); });
      var trk = hdr.indexOf('tracking-id') >= 0, uns = !trk && (hdr.indexOf('promise-date') >= 0 || hdr.indexOf('quantity-to-ship') >= 0);
      var rep = hdr.indexOf('picked-up-date') >= 0 || hdr.indexOf('current-shipment-status') >= 0 ? 'PICKED_UP' : trk ? 'WAITING_FOR_PICKUP' : uns ? 'UNSHIPPED' : '';
      if (want === 'U' && !uns) return { error: 'This is not the Unshipped orders report (it has ' + (trk ? 'tracking IDs' : 'other columns') + ').' };
      if ((want === 'W' || want === 'P') && !trk) return { error: 'This is not an Easy Ship report: it has no tracking-id column.' + (uns ? ' It looks like the Unshipped orders report.' : '') };
      if (want === 'W' && rep === 'PICKED_UP') return { error: 'This is the Picked up report, not Waiting for pickup.' };
      if (want === 'P') rep = 'PICKED_UP';
      if (!rep || hdr.indexOf('order-id') < 0) return null;
      var keep = COLS[rep];
      return { report: rep, rows: lines.slice(1).map(function (l) { var v = split(l), o = {}; hdr.forEach(function (k, i) { if (keep.indexOf(k) >= 0) o[k] = String(v[i] == null ? '' : v[i]).trim(); }); return o; }).filter(function (o) { return o['order-id']; }) };
    }
    function loadFile(f, want) {
      var rd = new FileReader();
      rd.onload = function () {
        var p = parseFile(rd.result, want);
        if (p && p.error) { A.msg = p.error + ' Nothing was loaded.'; A.filesOpen = true; paint(); return; }
        if (!p) { A.msg = 'This is not an Amazon Waiting for pickup, Unshipped or Picked up report.'; paint(); return; }
        A.msg = 'Loading ' + p.rows.length + ' rows…'; paint();
        L.sheetCall({ action: 'amzload', report: p.report, rows: p.rows }).then(function (r) {
          A.msg = r.ok ? ({ WAITING_FOR_PICKUP: 'Waiting for pickup', UNSHIPPED: 'Unshipped', PICKED_UP: 'Picked up' })[p.report] + ' report loaded: ' + r.rows + ' rows.' : (r.error || 'Not loaded.');
          return load(true);
        }).then(paint).catch(function () { A.msg = 'No internet: the file was not loaded.'; paint(); });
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
    function stickerLines(p) { // the old macro's text: "SKU - Qty - n" per item; a custom order shows its sizes from the order sheet instead of the MQW item
      var c = custom(p.order), out = [];
      if (c && c.lines.length) out = cusLines(c);
      p.items.forEach(function (r) { var s = String(r.sku || ''); if (c && c.lines.length && /^MQW-/i.test(s)) return; out.push(brand(s) + ' - Qty - ' + (r['quantity-purchased'] || 1)); });
      return out;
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

    // ---------- page ----------
    function view() {
      if (!D() && L.sheetOn() && !A.loaded) { A.loaded = true; L.h('<h2>Amazon orders</h2><div class="card small">Loading Amazon data…</div>'); load().then(function () { if (onPage()) paint(); }); return; }
      if (!A.loaded && L.sheetOn()) { A.loaded = true; load(true).then(function () { if (onPage() && !L.userBusy()) paint(); }); }
      paint();
      if (waiting()) watch();
    }
    function paint() {
      if (!onPage()) return;
      var d = D() || {}, mg = d.manage || (!L.sheetOn() && L.can('Owner')), tabs = [['pack', 'Pack'], ['hand', 'Hand over'], ['make', 'Make'], ['data', 'View data']];
      if (mg || d.admin || d.owner) tabs.push(['set', 'Settings']);
      if (tabs.map(function (t) { return t[0]; }).indexOf(A.tab) < 0) A.tab = 'pack';
      L.h('<div class="row" style="justify-content:space-between;align-items:center"><h2>Amazon orders' + (d.trial || (!L.sheetOn()) ? ' <span class="tag amz-trial">TRIAL · only you</span>' : '') + '</h2></div>' + statusHtml() +
        (A.msg ? '<div class="note small" id="amzMsg">' + esc(A.msg) + '</div>' : '') +
        '<div class="chips amz-tabs">' + tabs.map(function (t) { return '<button type="button" class="chip' + (A.tab === t[0] ? ' on' : '') + '" data-amz-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="amzBody"></div>' + filesHtml());
      bindStatus(); var fd = document.querySelector('.amz-files'); if (fd) fd.ontoggle = function () { A.filesOpen = fd.open; };
      document.querySelectorAll('[data-amz-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.dataset.amzTab; A.msg = ''; paint(); }; });
      ({ pack: paintPack, hand: paintHand, make: paintMake, data: paintData, set: paintSet })[A.tab]();
    }
    function body(html) { var b = el('amzBody'); if (b) b.innerHTML = html; return b; }
    function openCam(fn) { if (window.ArmorXCam) window.ArmorXCam.open(function (c) { fn(c); }, { keep: function () { return true; } }); }

    // ---- Pack: scan the shipping labels in the order they came out of the printer ----
    function paintPack() {
      var P = pack(), ok = P.list.filter(function (e) { return !e.bad; }), mg = L.can('Manager');
      var stk = stickers(ok).length;
      body('<div class="card"><h3>1. Scan the shipping labels, in the order they came out of the printer</h3>' +
        '<div class="row"><input id="amzIn" class="amz-in" placeholder="Scan or type the tracking ID" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn" id="amzCam">Camera</button></div>' +
        '<div id="amzFb" class="small" role="status"></div>' +
        (P.list.length ? '<table class="amz-list"><thead><tr><th>#</th><th>Tracking · order</th><th>Sticker · where the nets are</th><th></th></tr></thead><tbody>' + P.list.map(function (e, i) {
          var p = e.bad ? null : findParcel(e.trk), lines = e.bad ? [] : stickerText(e);
          return '<tr class="' + (e.bad ? 'amz-bad' : '') + '"><td>' + (i + 1) + '</td><td><b>' + esc(e.trk || e.code) + '</b><br><span class="small">' + esc(e.bad ? 'Not in the latest Amazon data: Refresh, or check the label' : e.order + (e.of > 1 ? ' · parcel ' + e.no + ' of ' + e.of : '')) + '</span></td>' +
            '<td class="small">' + (A.edit === i ? '<textarea id="amzEd" rows="4">' + esc(lines.join('\n')) + '</textarea><button type="button" class="btn" id="amzEdOk">Save</button>' : lines.map(esc).join('<br>') + (mg && !e.bad ? ' <button type="button" class="linkbtn" data-amz-ed="' + i + '">Edit</button>' : '')) + (e.text ? '<br><i>edited</i>' : '') + (p ? '<div class="muted">' + esc(where(p)) + '</div>' : '') + '</td><td><button type="button" class="pop-x" data-amz-x="' + i + '" aria-label="Remove">✕</button></td></tr>';
        }).join('') + '</tbody></table>' : '<div class="small muted">Nothing scanned yet.</div>') + '</div>' +
        '<div class="card amz-go"><h3>2. Print stickers</h3><div class="amz-count"><b>' + ok.length + '</b> scanned = <b>' + stk + '</b> sticker' + (stk === 1 ? '' : 's') + (P.list.length - ok.length ? ' · <span class="amz-badt">' + (P.list.length - ok.length) + ' not found</span>' : '') + '</div>' +
        '<div class="row"><button type="button" class="btn primary" id="amzPrint" data-n="' + ok.length + '"' + (ok.length && fresh('W') ? '' : ' disabled') + '>Print ' + stk + ' sticker' + (stk === 1 ? '' : 's') + '</button><button type="button" class="btn" id="amzA4"' + (ok.length ? '' : ' disabled') + '>A4 packing list</button><button type="button" class="btn" id="amzClr"' + (P.list.length ? '' : ' disabled') + '>Clear scans</button></div>' +
        (!fresh('W') && ok.length ? '<div class="small">Load the newest Waiting for pickup file first: stickers print only when it is green.</div>' : '') + '<div id="amzSure"></div></div>');
      var inp = el('amzIn'); if (!TOUCH) inp.focus();
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); packScan(inp.value); inp.value = ''; } };
      el('amzCam').onclick = function () { openCam(packScan); };
      document.querySelectorAll('[data-amz-x]').forEach(function (b) { b.onclick = function () { P.list.splice(Number(b.dataset.amzX), 1); A.edit = null; L.save(); paint(); }; });
      document.querySelectorAll('[data-amz-ed]').forEach(function (b) { b.onclick = function () { A.edit = Number(b.dataset.amzEd); paint(); }; });
      var eo = el('amzEdOk'); if (eo) eo.onclick = function () { P.list[A.edit].text = el('amzEd').value.trim(); A.edit = null; L.save(); paint(); };
      el('amzPrint').onclick = function () { if (!fresh('W')) return; L.printNow(stickers(ok), 'S'); };
      el('amzA4').onclick = function () { packSheet(ok); };
      el('amzClr').onclick = function () {
        el('amzSure').innerHTML = '<div class="cfm light"><div class="cfm-what">Clear all ' + P.list.length + ' scans?</div><div class="cfm-b"><button type="button" class="btn danger" id="amzClrY">Yes, clear</button><button type="button" class="btn" id="amzClrN">Back</button></div></div>';
        el('amzClrY').onclick = function () { P.list = []; L.save(); paint(); }; el('amzClrN').onclick = function () { el('amzSure').innerHTML = ''; };
      };
    }
    function fb(msg, bad) { var f = el('amzFb'); if (f) { f.innerHTML = msg; f.className = 'small ' + (bad ? 'amz-badt' : 'amz-okt'); } }
    function packScan(code) {
      var P = pack(), c = norm(code); if (!c) return;
      var at = P.list.map(function (e) { return norm(e.trk || e.code); }).indexOf(c), p = findParcel(c);
      if (p) at = P.list.map(function (e) { return e.trk; }).indexOf(p.trk);
      if (at >= 0) { L.beep(false); paint(); fb('Already scanned (#' + (at + 1) + '). Not added again.', true); return; }
      if (!p) { P.list.push({ code: c, bad: true, t: L.now() }); L.beep(false); L.save(); paint(); fb(esc(c) + ' is not in the latest Amazon data.', true); return; }
      P.list.push({ trk: p.trk, order: p.order, no: p.no, of: p.of, t: L.now() }); L.beep(true); L.save(); paint();
      fb('#' + P.list.length + ' ' + esc(p.trk) + ' · ' + esc(p.order), false);
    }
    function packSheet(list) { // A4 packing list in scan order: what goes into each parcel
      var d = document.createElement('div');
      d.innerHTML = '<div class="sheet"><h3>Packing list · ' + esc(new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) + ' · ' + list.length + ' parcels</h3><table><thead><tr><th>✓</th><th>#</th><th>Tracking</th><th>Order</th><th>Items</th></tr></thead><tbody>' +
        list.map(function (e, i) { return '<tr><td>☐</td><td>' + (i + 1) + '</td><td>' + esc(e.trk) + '</td><td>' + esc(e.order) + (e.of > 1 ? '<br>parcel ' + e.no + '/' + e.of : '') + '</td><td>' + stickerText(e).map(esc).join('<br>') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      L.printLabels([d.firstChild], 'A4P');
    }

    // ---- Hand over: scan each parcel as it goes to the courier ----
    function handDay() { var t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
    function handList() { // today's hand overs: from the sheet, plus scans on this phone not sent yet
      var s = S(), today = handDay(), got = {}, out = [];
      ((D() && D().hand) || []).forEach(function (x) { if (x.day === today) { got[x.id] = 1; out.push(x); } });
      (s.amzHand || []).forEach(function (x) { if (x.day === today && !got[x.id] && !x.undone) out.push(x); });
      var gone = {}; (s.amzHand || []).forEach(function (x) { if (x.undone) gone[x.id] = 1; });
      return out.filter(function (x) { return !gone[x.id]; }).sort(function (a, b) { return a.t < b.t ? 1 : -1; });
    }
    function paintHand() {
      var list = handList(), ps = parcels(), done = {}, trial = D() && D().trial;
      list.forEach(function (x) { done[norm(x.trk)] = 1; });
      var miss = ps.filter(function (p) { return !done[norm(p.trk)]; }), handed = ps.length - miss.length;
      var y = new Date(Date.now() - 864e5), yd = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0'), pk = {};
      rows('P').forEach(function (r) { pk[norm(r['tracking-id'])] = 1; });
      var notPicked = rows('P').length ? ((D() && D().hand) || []).filter(function (x) { return x.day === yd && x.trk && !pk[norm(x.trk)]; }) : [];
      body('<div class="card"><h3>Scan each parcel as it goes to the courier</h3>' + (trial ? '<div class="small">Trial: nothing is marked Shipped.</div>' : '') +
        '<div class="row"><input id="amzHIn" class="amz-in" placeholder="Scan the shipping label" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn" id="amzHCam">Camera</button></div><div id="amzFb" class="small" role="status"></div>' +
        '<div class="amz-count"><b>' + handed + '</b> of <b>' + ps.length + '</b> handed over' + (list.length - handed > 0 ? ' · ' + (list.length - handed) + ' other scan' + (list.length - handed > 1 ? 's' : '') : '') + '</div></div>' +
        (notPicked.length ? '<div class="card amz-warn"><h3>Handed over yesterday, but not in Amazon\'s Picked up report</h3>' + notPicked.map(function (x) { return '<div>' + esc(x.trk) + ' · ' + esc(x.order) + '</div>'; }).join('') + '</div>' : '') +
        (miss.length ? '<details class="card"' + (handed ? ' open' : '') + '><summary><b>Not handed over yet: ' + miss.length + '</b></summary>' + miss.map(function (p) { return '<div class="small">' + esc(p.trk) + ' · ' + esc(p.order) + '</div>'; }).join('') + '</details>' : (ps.length ? '<div class="card amz-okt"><b>All ' + ps.length + ' parcels handed over.</b></div>' : '')) +
        (list.length ? '<div class="card"><h3>Scanned today</h3><table class="amz-list"><tbody>' + list.map(function (x) { var known = ps.some(function (p) { return norm(p.trk) === norm(x.trk); }) || !x.trk; return '<tr class="' + (known ? '' : 'amz-bad') + '"><td>' + esc(L.fmtT(x.t)) + '</td><td><b>' + esc(x.trk) + '</b> ' + esc(x.order || (known ? '' : 'not in the latest data')) + (x.nets ? '<br><span class="small">Shipped: ' + x.nets.split(',').length + ' net(s)</span>' : '') + '</td><td><button type="button" class="btn" data-amz-un="' + esc(x.id) + '">Undo</button></td></tr>'; }).join('') + '</tbody></table></div>' : ''));
      var inp = el('amzHIn'); if (!TOUCH) inp.focus();
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); handScan(inp.value); inp.value = ''; } };
      el('amzHCam').onclick = function () { openCam(handScan); };
      document.querySelectorAll('[data-amz-un]').forEach(function (b) { b.onclick = function () { handUndo(b.dataset.amzUn); }; });
    }
    function handScan(code) {
      var c = norm(code); if (!c) return;
      var p = findParcel(c), trk = p ? p.trk : c;
      if (handList().some(function (x) { return norm(x.trk) === norm(trk); })) { L.beep(false); paint(); fb('Already handed over.', true); return; }
      var ev = { id: L.newId(), type: 'AMZHAND', trk: trk, order: p ? p.order : '', t: L.now() }, s = S();
      s.amzHand = (s.amzHand || []).filter(function (x) { return Date.now() - new Date(x.t).getTime() < 3 * 864e5; });
      s.amzHand.push({ id: ev.id, trk: trk, order: ev.order, t: ev.t, day: handDay() });
      L.queue(ev); L.beep(!!p); L.save(); paint();
      fb(p ? 'Handed over: ' + esc(p.trk) + ' · ' + esc(p.order) : esc(c) + ' is not in the latest Amazon data. Saved anyway.', !p);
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
      var d = D() || {}, all = plan(), days = [], mg = d.manage || (!L.sheetOn() && L.can('Owner'));
      all.forEach(function (l) { if (days.indexOf(l.day) < 0) days.push(l.day); });
      if (!A.days) { A.days = {}; if (days[0] != null) A.days[days[0]] = 1; }
      var list = all.filter(function (l) { return A.days[l.day]; }), alerts = (d.sent || []).filter(function (x) { return custom(x.order); });
      var tick = list.filter(function (l) { return (l.kind === 'make' || l.kind === 'stock') && !A.untick[l.order + '|' + l.item] && (l.kind === 'make' || A.tickStock && A.tickStock[l.order + '|' + l.item]); });
      var nets = tick.reduce(function (a, l) { return a + l.qty; }, 0), cnt = function (k) { return list.filter(function (l) { return l.kind === k; }).reduce(function (a, l) { return a + l.qty; }, 0); };
      body((alerts.length ? '<div class="card amz-warn"><h3>Changed to custom after sending</h3>' + alerts.map(function (x) { return '<div>' + esc(x.order) + ' was sent in <b>' + esc(x.wo) + '</b> as ' + esc(x.sku) + ', but is now in the custom order sheet. Take its net out on Work orders.</div>'; }).join('') + '</div>' : '') +
        '<div class="card"><h3>Ship dates</h3><div class="chips">' + days.map(function (x) { return '<button type="button" class="chip' + (A.days[x] ? ' on' : '') + '" data-amz-day="' + esc(x) + '">' + esc(dayText(x)) + '</button>'; }).join('') + (days.length > 1 ? '<button type="button" class="chip" data-amz-day="*">All</button>' : '') + '</div>' +
        (L.racksOn() ? '<div class="small">Checked against the stock on the racks and on top. Only what is not in stock goes to production.</div>' : mg ? '<div class="amz-switch small"><b>Cm sizes:</b> <span class="chips"><button type="button" class="chip' + (d.check ? ' on' : '') + '" data-amz-chk="1">Check stock</button><button type="button" class="chip' + (d.check ? '' : ' on') + '" data-amz-chk="0">Send all cm sizes to production</button></span>' + (d.checkBy ? ' <span class="muted">set by ' + esc(d.checkBy) + ', ' + esc(L.fmtT(d.checkAt)) + '</span>' : '') + '</div>' : '<div class="small">' + (d.check ? 'Cm sizes: checked against stock.' : 'Cm sizes: all go to production.') + '</div>') +
        (d.check && d.stockErr && !L.racksOn() ? '<div class="small amz-badt">' + esc(d.stockErr) + '</div>' : '') +
        '<div class="small">' + cnt('make') + ' to make · ' + cnt('stock') + ' from stock · ' + cnt('feet') + ' ready stock (feet) · ' + cnt('custom') + ' custom · ' + cnt('sent') + ' already sent</div></div>' +
        (list.length ? '<div class="card"><table class="amz-list"><thead><tr><th></th><th>Ship</th><th>Net · order</th><th>Qty</th><th>What</th></tr></thead><tbody>' + list.map(function (l) {
          var k = l.order + '|' + l.item, can = l.kind === 'make' || l.kind === 'stock', on = can && !A.untick[k] && (l.kind === 'make' || (A.tickStock && A.tickStock[k]));
          return '<tr class="amz-k-' + l.kind + '"><td>' + (can ? '<input type="checkbox" data-amz-t="' + esc(k) + '" data-kind="' + l.kind + '"' + (on ? ' checked' : '') + '>' : '') + '</td><td>' + esc(dayText(l.day)) + (l.late ? ' <b>late</b>' : '') + '</td><td><b>' + esc(l.k.size + (l.k.feet ? ' ft' : ' cm') + ' ' + l.k.col) + '</b><br><span class="small muted">' + esc(l.order) + '</span></td><td>' + l.qty + '</td><td>' + esc(l.say) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="card small muted">' + (rows('U').length ? 'No window nets for these dates.' : 'No Unshipped orders yet: tap Refresh.') + '</div>') +
        '<div class="card amz-go"><div class="row"><button type="button" class="btn primary" id="amzSend" data-n="' + nets + '"' + (nets && fresh('U') && !A.busy ? '' : ' disabled') + '>Send ' + nets + ' net' + (nets === 1 ? '' : 's') + ' to production and print labels</button><button type="button" class="btn" id="amzCut"' + (nets ? '' : ' disabled') + '>A4 cutting list</button>' +
          (L.racksOn() && L.can('Manager') && cnt('stock') ? '<button type="button" class="btn" id="amzPick">Add ' + cnt('stock') + ' from stock to a pick list</button>' : '') + '</div>' +
        (!fresh('U') && nets ? '<div class="small">Refresh Amazon data first: sending works only when it is green.</div>' : '') + '<div id="amzSure"></div>' + historyHtml() + '</div>');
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
    function askSend(lines) {
      if (!fresh('U') || !lines.length) return;
      var n = lines.reduce(function (a, l) { return a + l.qty; }, 0), b = el('amzSure');
      b.innerHTML = '<div class="cfm light"><div class="cfm-what">Send <b>' + n + ' window net' + (n > 1 ? 's' : '') + '</b> (cm) to production: ' + esc(byColour(lines)) + '. One label per net.' + (D() && D().trial ? ' <b>TRIAL</b>: only you see this work order.' : '') + '</div><div class="cfm-b"><button type="button" class="btn primary" id="amzSendY">Yes, send and print</button><button type="button" class="btn" id="amzSendN">Back</button></div></div>';
      el('amzSendN').onclick = function () { b.innerHTML = ''; };
      el('amzSendY').onclick = function () { send(lines); };
    }
    function send(lines) {
      var pick = lines.map(function (l) { return { order: l.order, item: l.item }; }), key = JSON.stringify(pick), s = S();
      if (!s.amzReq || s.amzReq.key !== key) s.amzReq = { key: key, req: 'AQ-' + L.newId() }; // sent twice (answer lost): made once
      A.busy = true; A.msg = 'Sending to production…'; paint();
      L.sheetCall({ action: 'amzsend', req: s.amzReq.req, station: (s.settings && s.settings.station) || '', lines: pick }).then(function (r) {
        A.busy = false;
        if (!r.ok) { A.msg = r.error || 'Not sent.'; paint(); return; }
        s.amzReq = null;
        var made = (r.orders || []).map(function (o) { return L.cusTake(o); }); L.save();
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
      body('<div class="card"><input id="amzQ" class="amz-in" placeholder="Search order, tracking ID or SKU" value="' + esc(A.q) + '"></div>' + sets.map(function (s) {
        var r = (D() && D().reports && D().reports[s[0]]) || { cols: [], rows: [] }, hit = r.rows.filter(function (a) { return !q || a.join(' ').toUpperCase().indexOf(q) >= 0; });
        return '<details class="card"' + (q && hit.length ? ' open' : '') + '><summary><b>' + s[1] + '</b> · ' + r.rows.length + ' rows' + (g[s[0]] ? ' · ' + esc(L.fmtT(g[s[0]])) : '') + (q ? ' · ' + hit.length + ' found' : '') + '</summary><div class="amz-scroll"><table class="amz-list small"><thead><tr>' + r.cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          hit.slice(0, 200).map(function (a) { return '<tr>' + a.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></details>';
      }).join(''));
      var i = el('amzQ'); i.oninput = function () { A.q = i.value; var p = i.selectionStart; paintData(); var j = el('amzQ'); j.focus(); j.setSelectionRange(p, p); };
    }

    // ---- Settings: who sees the page (owner), office PC key, stock sheet (admin), who else may use it (managers) ----
    function paintSet() {
      var d = D() || {}, url = L.sheetUrl();
      body((d.owner ? '<div class="card"><h3>Who sees Amazon orders</h3><div class="chips">' + [['trial', 'Trial: only me'], ['managers', 'Managers (+ people they choose)'], ['everyone', 'Everyone']].map(function (m) { return '<button type="button" class="chip' + (d.mode === m[0] ? ' on' : '') + '" data-amz-mode="' + m[0] + '">' + m[1] + '</button>'; }).join('') + '</div>' +
          '<div class="small">Trial: work orders and labels from this page are yours only (labels say TRIAL), hand over marks nothing Shipped and the order sheet is not written.</div>' +
          '<div class="row"><button type="button" class="btn danger" id="amzDel">Delete trial data</button></div></div>' +
          '<div class="card"><h3>Office PC (Amazon data)</h3><div class="small">Give these two to the office PC. Keep the key private.</div>' +
          '<div class="small">Web app link: <code class="amz-code">' + esc(url) + '</code></div><div class="small">Feed key: <code class="amz-code">' + (d.key ? esc(d.key) : 'none yet') + '</code></div>' +
          '<div class="small">Office PC last asked: ' + esc(st().seen ? L.fmtT(st().seen) : 'never') + '</div><div class="row"><button type="button" class="btn" id="amzKey">' + (d.key ? 'Make a new key (the old one stops)' : 'Make the key') + '</button></div></div>' : '') +
        (d.admin ? '<div class="card"><h3>Window stock sheet (cm)</h3><div class="small">Used when Make is set to Check stock. Sizes down column A, colours BK WH GR CR across.</div><div class="row" style="align-items:flex-end"><label class="f" style="flex:1 1 300px">Sheet link<input id="amzStk" placeholder="' + (d.stockSet ? 'set (paste a new link to change)' : 'https://docs.google.com/spreadsheets/d/…') + '"></label><label class="f">Tab<input id="amzStkT" value="' + esc(d.stockTab || 'Inventory(CM)') + '"></label><button type="button" class="btn" id="amzStkGo">Save</button></div></div>' : '') +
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

    return { view: view, parseFile: parseFile, stickerLines: stickerLines, plan: plan };
  };
})();
