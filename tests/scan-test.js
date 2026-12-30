// Browser test of the Scan station: drives the real app in headless Chrome and checks the warehouse rules.
// Needs Playwright (`npm i -g playwright` or any machine that has it). Run: `node tests/scan-test.js`.
// It never talks to the Google Sheet: the test starts with no sheet connected and blocks Google requests.
'use strict';
const path = require('path');
const { chromium } = require('playwright');

// 11 Nov 2026: no R6 backup boxes for now; extra stock sits on top of the racks (TOP, old labels 2F still work).
const NET = 'DN-185x90-BK', PICK = 'AR-C4-R3', OLD_R6 = 'AR-C4-R6', SLOW = 'AR-C4-R1'; // 22 Nov 2026: no 3-colour boxes, every box one colour
function batch(id, made) {
  return { id, net: NET, qty: 20, good: 20, stage: 5, created: made, by: 'Manager', history: [{ stage: 0, by: 'Manager', qty: 20, rej: 0, t: made }], loc: null };
}
const STATE = {
  seq: 2, stock: {}, log: [], boxes: {}, demo: false, layout: 'v7', settings: { batchSize: '50x25', noCheck: { 'EMP-06': true } }, // check before saving: off for this tester (tested on its own below)
  workers: [{ id: 'EMP-06', name: 'Test Picker', role: 'Racks & dispatch' }, { id: 'EMP-07', name: 'Test Stitcher', role: 'Stitching' }],
  auth: { t: 'test-token', exp: Date.now() + 864e5, id: 'EMP-06', name: 'Test Picker', level: 'Owner' }, // signed in as the owner (no sheet in this test)
  batches: { 'WO-0001': batch('WO-0001', '2026-11-01T08:00:00.000Z'), 'WO-0002': batch('WO-0002', '2026-11-05T08:00:00.000Z') },
};

// [what we scan, text the feedback must contain]
const STEPS = [
  ['EMP-06', 'Hello Test Picker'],             // signed in: your own badge just says hello
  ['EMP-07', 'Sign out first'],                 // another person's badge never switches without their PIN
  ['WO-0001', 'ready for the rack'],
  [PICK, 'still has older nets'],               // FIFO: never rack-in on top of older nets
  ['2F', '20 nets in'],                          // extra stock goes on top of the racks; an old 2F label still works
  ['CMD-OUT', 'OUT mode on'],
  [OLD_R6, 'Unknown code'],                      // R6 backup boxes are not in use
  [PICK, 'Enter the quantity'],
  ['3', 'now 17 in total'],
  [PICK, 'Enter the quantity'],
  ['50', 'Only 17 on hand'],                     // cannot ship more than we have
  ['CMD-EMPTY', 'EMPTY mode on'],
  [PICK, 'marked empty'],
  ['CMD-SWAP', 'SWAP mode on'],
  [PICK, 'Fill it from the top of the racks'],   // no backup box: refill straight from TOP
  ['CMD-REFILL', 'REFILL mode on'],
  [PICK, 'take batch WO-0001'],                  // refill takes the oldest batch on top of the racks
  [PICK, 'is not empty'],                        // FIFO: never pour new nets on top
  ['CMD-EMPTY', 'EMPTY mode on'],
  [PICK, 'marked empty'],
  ['CMD-EMPTY', 'EMPTY mode on'],
  ['AR-C1-R3', 'Swap now'],                      // 210x100 keeps its backups on R1-R5 in AR C1-C3
  ['CMD-SWAP', 'SWAP mode on'],
  ['AR-C1-R2', 'Swap:'],
  ['CMD-CANCEL', 'Cleared'],
  ['CMD-CANCEL', 'Cleared'],
  ['WO-0002', 'ready for the rack'],
  [PICK, '20 nets in'],                          // rack-in into an EMPTY box is allowed
  ['XYZ-1', 'Unknown code'],
  // undo my last scan: needs a reason, puts everything back, only once
  ['CMD-UNDO', 'Tap why'],
  ['@tap', '[data-why="Wrong box"]', 'Undone:'],
  ['CMD-UNDO', 'Nothing to undo'],
  ['WO-0002', 'ready for the rack'],             // the batch is back at Packing, so it can be racked again
  [PICK, '20 nets in'],
  // a count that changes stock asks for a reason
  ['CMD-COUNT', 'COUNT mode on'],
  [PICK, 'Enter the quantity'],
  ['35', 'Why is it different'],
  ['5', 'Tap a reason first'],
  ['@tap', '[data-why="Picked without scanning"]', 'now 35 in total'],
  ['@tap', '[data-undo]', 'Tap why'],              // undo button on screen
  ['@tap', '[data-why="Wrong number"]', 'is 37 in total'],
  [PICK, 'Enter the quantity'],
  ['37', 'now 37 in total'],                     // same as the system: no reason needed
  // box count (opening count): scan the shelf, type the number
  ['CMD-BOXCOUNT', 'BOX RECOUNT mode on'],
  [PICK, 'Count the nets'],
  ['50', 'Check this number'],                   // a very high number asks "Are you sure?" once, never blocked
  ['@tap', '[data-cfm="0"]', 'Not saved'],
  ['18', 'AR-C4-R3: 18 counted'],
  ['AR-C4-R2', 'Count the nets'],
  ['0', 'AR-C4-R2: 0 counted'],                  // an empty box is just 0
  [SLOW, '185x100 Black'],                       // one colour per box: AR R1 C4-C6 = 185x100 Black, Brown, Grey
  ['4', 'AR-C4-R1: 4 counted'],
  ['AR-C5-R1', '185x100 Brown'],
  ['3', 'AR-C5-R1: 3 counted'],
  ['AR-C6-R1', '185x100 Grey'],
  ['2', 'AR-C6-R1: 2 counted'],
  ['@tap', '[data-undo]', 'Tap why'],
  ['@tap', '[data-why="Wrong number"]', 'Undone:'],
  ['TOP', 'Top of racks'],
  ['@floor', 'Black', 'Count the nets'],
  ['@toppart', '5', 'on top of the racks: 1 part box (5) = 5 counted'], // top of the racks: full boxes + part boxes
  ['CMD-CANCEL', 'Cleared'],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/google|googleapis|gstatic/, (r) => r.abort());
  await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(STATE));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#scan');
  await page.waitForSelector('#scanIn');

  let failed = 0;
  for (const step of STEPS) {
    let code = step[0], want = step[1];
    if (code === '@tap') { await page.click(step[1]); code = 'tap ' + step[1].replace(/\[data-|\]|"/g, ''); want = step[2]; }
    else if (code === '@floor') { await page.selectOption('#bcSize', '185x90'); await page.click('[data-col="' + step[1] + '"]'); code = '185x90 ' + step[1]; want = step[2]; }
    else if (code === '@toppart') { await page.fill('#btAdd', step[1]); await page.click('#btAddB'); await page.click('#btSave'); code = 'part ' + step[1]; want = step[2]; }
    else { await page.fill('#scanIn', code); await page.press('#scanIn', 'Enter'); }
    const got = (await page.textContent('#fb')).replace(/\s+/g, ' ').trim();
    const ok = got.includes(want);
    if (!ok) failed++;
    console.log((ok ? 'ok    ' : 'FAIL  ') + code.padEnd(11) + (ok ? want : 'wanted "' + want + '"\n      got    "' + got + '"'));
  }
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  function expect(name, ok) { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name); }
  let S = await st();
  expect('stock of ' + NET + ' is ' + S.stock[NET] + ' (want 37: 20 in, 3 out, 20 in, undo, 20 in again)', S.stock[NET] === 37);
  expect('undone rack-in is marked UNDONE in the log', S.log.some((e) => e.type === 'IN' && e.wo === 'WO-0002' && / · UNDONE/.test(e.note)));
  expect('every undo saved its reason', S.log.filter((e) => e.type === 'UNDO').map((e) => e.reason).join() === 'Wrong number,Wrong number,Wrong box');
  expect('count change saved with its reason', S.log.some((e) => e.type === 'COUNT' && e.qty === 35 && e.reason === 'Picked without scanning'));
  expect('box count: ' + Object.keys(S.counts).sort().join(' '), Object.keys(S.counts).sort().join(' ') === ['TOP|' + NET, 'AR-C4-R2|DN-185x85-BK', SLOW + '|DN-185x100-BK', 'AR-C5-R1|DN-185x100-BR', PICK + '|' + NET].sort().join(' '));

  // the manager applies the box count on the Stock page; a change needs a reason
  await page.evaluate(() => { location.hash = 'stock'; });
  await page.click('#bcOpen');
  await page.click('#bcApply');
  expect('apply without a reason is refused', (await page.textContent('#bcMsg')).includes('Pick a reason first'));
  await page.selectOption('#bcWhy', 'Opening count');
  await page.click('#bcApply');
  S = await st();
  expect('applied: ' + NET + ' is ' + S.stock[NET] + ' (want 23 = 18 in box + 5 on top)', S.stock[NET] === 23);
  expect('applied: 185x100 Black 4, Brown 3, Grey not counted so unchanged', S.stock['DN-185x100-BK'] === 4 && S.stock['DN-185x100-BR'] === 3 && !S.stock['DN-185x100-GR']);
  expect('box counted 0 is marked empty', (S.boxes['AR-C4-R2'] || {}).state === 'empty' && S.stock['DN-185x85-BK'] === 0);
  expect('applied counts are cleared, nothing left over', Object.keys(S.counts).length === 0);
  expect('apply logged with the reason', S.log.some((e) => e.type === 'COUNT' && e.net === NET && e.qty === 23 && e.reason === 'Opening count'));

  // the count sheet also needs a reason for a change
  await page.click('#cntMode');
  await page.fill('tr[data-id="' + NET + '"] [data-k=r]', '30');
  await page.click('#cntSave');
  expect('count sheet without a reason is refused', (await page.textContent('#cntMsg')).includes('Pick a reason first'));
  await page.selectOption('#cntWhy', 'Found extra nets');
  await page.click('#cntSave');
  S = await st();
  expect('count sheet saved 30 with its reason', S.stock[NET] === 30 && S.log[0].reason === 'Found extra nets');

  // put away (opening count, net first): type the size, tap the color, the app shows the box; adds add up
  await page.evaluate(() => { location.hash = 'scan'; }); await page.waitForSelector('#scanIn');
  const fbText = async () => (await page.textContent('#fb')).replace(/\s+/g, ' ');
  const scan = async (c) => { await page.fill('#scanIn', c); await page.press('#scanIn', 'Enter'); };
  const PA = 'DN-210x90-BK', PA_BOX = 'CL-C1-R3';
  const paBefore = (await st()).stock[PA] || 0;
  await scan('CMD-PUTAWAY');
  expect('put away mode asks for the size', (await fbText()).includes('Type the size') && !!(await page.$('#paSize')));
  await page.fill('#paSize', '210 9');
  expect('typing 210 9 lists 210 x 90 and friends', !!(await page.$('[data-pa-size="210x90"]')) && !(await page.$('[data-pa-size="205x90"]')));
  await page.click('[data-pa-size="210x90"]');
  await page.click('[data-pa-net="' + PA + '"]');
  expect('the box shows in big letters with a plain hint', (await page.textContent('.pa-loc')) === PA_BOX && (await page.textContent('.pa-hint')).includes('Rack C · left side · column 1 · row 3'));
  await page.click('[data-pa-add="1"]');
  expect('+1 recorded', (await fbText()).includes('Now 1 there'));
  await page.click('.pa-same');
  await page.fill('#paQty', '4'); await page.press('#paQty', 'Enter');   // other number: type it
  expect('+4 adds up to 5', (await fbText()).includes('Now 5 there'));
  await page.click('.pa-same');
  await scan(PICK);
  expect('scanning the wrong shelf says where it goes', (await fbText()).includes('Wrong box'));
  await scan(PA_BOX);
  expect('scanning the right shelf confirms it', (await fbText()).includes('Right box'));
  expect('the top block shows how many are on top now', (await page.textContent('.pa-top-now')).includes('On top now'));
  await page.click('[data-pa-topfull]');
  expect('box full: Full boxes 1, Put on top = a full box (25) on top', (await st()).shelf['TOP|' + PA].qty === 25 && /full box/.test(await fbText()));
  await page.click('[data-undo]'); await page.click('[data-why="Wrong number"]');
  expect('undo takes the full box back off the top', !(await st()).shelf['TOP|' + PA]);
  await page.fill('#paSize', '2109'); await page.click('[data-pa-size="210x90"]'); await page.click('[data-pa-net="' + PA + '"]');
  await page.fill('#paTopQty', '3'); await page.click('[data-pa-topother]');
  expect('part box: type 3, a part box of 3 on top of the rack', (await fbText()).includes('top of the rack') && (await st()).shelf['TOP|' + PA].qty === 3 && (await st()).shelf['TOP|' + PA].parts.join() === '3');
  await page.click('[data-undo]'); await page.click('[data-why="Wrong number"]');
  S = await st();
  expect('undo takes only the last add back off: box 5, nothing on top', S.shelf[PA_BOX + '|' + PA].qty === 5 && !S.shelf['TOP|' + PA] && !!(await page.$('#paSize')));
  expect('put away goes into stock straight away (+5), not into the box count list', S.stock[PA] === paBefore + 5 && !Object.keys(S.counts).some((k) => k.endsWith('|' + PA)));
  await page.fill('#paSize', '210100'); await page.click('[data-pa-size="210x100"]'); await page.click('[data-pa-net="DN-210x100-BK"]');
  await scan('20');
  await page.click('.pa-same');
  expect('a full box sends the next nets to the next box with room', (await page.textContent('.pa-loc')) === 'AR-C1-R2'); // 210x100: 3 boxes per colour (R2, R3, R4)
  await scan('CMD-CANCEL');
  // OUT: same steps as IN, the nets come out of the box
  expect('IN and OUT are the two big buttons at the bottom', (await page.$$eval('.acts-io .act.io', (a) => a.map((b) => b.textContent).join(','))) === 'IN,OUT');
  const outBefore = (await st()).stock[PA];
  await page.click('[data-act="TAKEOUT"]');
  expect('OUT asks for the size', (await fbText()).includes('OUT') && !!(await page.$('#paSize')));
  await page.fill('#paSize', '2109'); await page.click('[data-pa-size="210x90"]'); await page.click('[data-pa-net="' + PA + '"]');
  expect('OUT shows the box that has the nets', (await page.textContent('.pa-loc')) === PA_BOX && (await page.textContent('.pa-go')).includes('Take it out'));
  await page.click('[data-pa-add="2"]');
  S = await st();
  expect('OUT 2: box 5 -> 3, stock down 2, logged as OUT with the box', (await fbText()).includes('Took out 2') && S.shelf[PA_BOX + '|' + PA].qty === 3 && S.stock[PA] === outBefore - 2 && S.log[0].type === 'OUT' && S.log[0].loc === PA_BOX);
  await page.click('[data-undo]'); await page.click('[data-why="Wrong number"]');
  S = await st();
  expect('undo OUT puts the 2 back in the box and in stock', S.shelf[PA_BOX + '|' + PA].qty === 5 && S.stock[PA] === outBefore && !!(await page.$('#paSize')));
  await page.click('.pa-same'); await page.fill('#paQty', '150'); await page.press('#paQty', 'Enter');
  expect('OUT more than in stock is refused', (await fbText()).includes('in stock') && (await st()).stock[PA] === outBefore);
  await scan('WO-0002');
  expect('scanning a batch label in OUT fills in its size and color', (await fbText()).includes('185') && !!(await page.$('.pa-loc')));
  await scan('CMD-CANCEL');
  await page.evaluate(() => { location.hash = 'dashboard'; }); await page.waitForTimeout(150);
  expect('dashboard shows the put aways so far', (await page.textContent('#app')).includes('Put away so far'));

  // number per box: the rack map shows it, a manager changes one box with a reason, the total moves by the difference
  await page.evaluate(() => { location.hash = 'racks'; }); await page.waitForSelector('[data-b="' + PA_BOX + '"]');
  expect('rack map tile shows the number in the box', (await page.textContent('[data-b="' + PA_BOX + '"] .q')) === '5');
  await page.click('[data-b="' + PA_BOX + '"]');
  expect('box info marks this box', (await page.textContent('#boxInfo')).includes('this box'));
  const popTxt = await page.textContent('#boxInfo');
  expect('box pop-up: total first, a line per place (pick box, top), adds up, out today, no box pictures', /Total in stock/.test(popTxt) && /Pick box CL-C1-R3/.test(popTxt) && /On top of the racks/.test(popTxt) && /Adds up to/.test(popTxt) && /Out today/.test(popTxt) && /Ready to pick on the racks/.test(popTxt) && !(await page.$('#boxInfo .tb')));
  expect('box pop-up: the lines add up to the total', await page.$eval('#boxInfo', (e) => e.querySelector('.pop-tot b').textContent === e.querySelector('.pl.sum b').textContent));
  let s1 = (await st()).stock[PA];
  await page.click('.pop-edit summary'); await page.fill('#bqQty', '7'); await page.click('#bqSave');
  expect('box change needs a reason', (await page.textContent('#bqMsg')).includes('reason'));
  await page.selectOption('#bqWhy', 'Found extra nets'); await page.click('#bqSave');
  S = await st();
  expect('box change 5 → 7: box 7, total +2, logged with reason', S.shelf[PA_BOX + '|' + PA].qty === 7 && S.stock[PA] === s1 + 2 && S.log[0].type === 'BOXQTY' && S.log[0].reason === 'Found extra nets');
  // a pick from that box takes it off the box too
  await page.evaluate(() => { location.hash = 'scan'; }); await page.waitForSelector('#scanIn');
  await scan('CMD-OUT'); await scan(PA_BOX); await scan('2');
  S = await st();
  expect('a pick from a box takes 2 off that box', S.shelf[PA_BOX + '|' + PA].qty === 5 && S.stock[PA] === s1);
  await scan('CMD-CANCEL');

  // Excel: download, upload with preview, refused rows, save, undo the upload
  await page.evaluate(() => { location.hash = 'stock'; }); await page.waitForSelector('#xlFold'); await page.click('#xlFold summary'); await page.waitForSelector('#xlDown');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#xlDown')]);
  const xfile = await dl.path();
  expect('Excel download is an .xlsx file', /\.xlsx$/.test(dl.suggestedFilename()) && require('fs').readFileSync(xfile).slice(0, 2).toString() === 'PK');
  await page.setInputFiles('#xlUp', xfile);
  await page.waitForFunction(() => /rows read/.test(document.getElementById('xlMsg').textContent));
  expect('uploading the same file back: no changes', (await page.textContent('#xlMsg')).includes(' 0 changes') && (await page.textContent('#xlPrev')).includes('Nothing to save'));
  const csv = 'Net ID,Size,Color,Box,Box type,In box\n' + PA + ',210x90,Black,' + PA_BOX + ',pick,9\n' + PA + ',210x90,Black,TOP,top,3\nDN-999,x,x,AL-C1-R1,pick,3\n' + PA + ',210x90,Black,AL-C1-R1,pick,4\n' + PA + ',210x90,Black,' + PA_BOX + ',pick,lots\n';
  s1 = (await st()).stock[PA];
  await page.setInputFiles('#xlUp', { name: 'counts.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForFunction(() => /rows read/.test(document.getElementById('xlMsg').textContent));
  const pvTxt = await page.textContent('#xlPrev');
  expect('upload preview: 2 changes, unknown net, wrong box and bad number refused', (await page.textContent('#xlMsg')).includes('2 changes') && pvTxt.includes('unknown Net ID') && pvTxt.includes('not a home') && pvTxt.includes('not a whole number'));
  expect('nothing saved before you press Save', (await st()).shelf[PA_BOX + '|' + PA].qty === 5);
  await page.selectOption('#xlWhy', 'Opening count'); await page.click('#xlOk');
  S = await st();
  expect('upload saved: box 9, top 3, total +7, each logged as Excel upload', S.shelf[PA_BOX + '|' + PA].qty === 9 && S.shelf['TOP|' + PA].qty === 3 && S.stock[PA] === s1 + 7 && S.log.filter((e) => e.type === 'BOXQTY' && e.upload).length === 2);
  await page.waitForSelector('#xlUndo'); await page.click('#xlUndo');
  S = await st();
  expect('undo the upload: numbers and total back', S.shelf[PA_BOX + '|' + PA].qty === 5 && S.shelf['TOP|' + PA].qty === 0 && S.stock[PA] === s1);
  await page.setInputFiles('#xlUp', { name: 'top.csv', mimeType: 'text/csv', buffer: Buffer.from('Net ID,Size,Color,Box,Box type,In box\n' + PA + ',210x90,Black,TOP,top,550\n') });
  await page.waitForFunction(() => /rows read/.test(document.getElementById('xlMsg').textContent));
  expect('upload: 550 on top (22 boxes of 25) is accepted, not refused', (await page.textContent('#xlMsg')).includes('1 change') && !(await page.textContent('#xlPrev')).includes('not a whole number'));
  // a real Excel file: compressed, shared strings, the first sheet stored as sheet2.xml
  await page.setInputFiles('#xlUp', path.join(__dirname, 'fixtures', 'excel-deflate.xlsx'));
  await page.waitForFunction(() => /rows read|Could not/.test(document.getElementById('xlMsg').textContent));
  expect('a compressed Excel file from Excel is read (2 changes: box 11, top 2)', (await page.textContent('#xlMsg')).includes('2 changes') && (await page.textContent('#xlPrev')).includes('11'));

  // pick list Final: the whole list comes off stock once; OUT then only ticks it off (and takes it off the box)
  s1 = (await st()).stock[PA];
  await page.evaluate(() => { location.hash = 'pick'; }); await page.waitForSelector('#pIn');
  await page.fill('#pIn', '210x90 Black 2'); await page.click('#pGo'); await page.click('#pFin');
  expect('Final asks: remove all these nets from stock now?', (await page.textContent('#pFinal')).includes('Remove all these nets from stock now?'));
  await page.click('#pYes');
  S = await st();
  const PL = Object.keys(S.picks || {})[0];
  expect('Yes: the list comes off stock and off the box at once (−2), logged once as PICKLIST', S.stock[PA] === s1 - 2 && S.shelf[PA_BOX + '|' + PA].qty === 3 && PL && S.picks[PL].lines[PA].qty === 2 && S.log[0].type === 'PICKLIST' && S.log[0].qty === 2);
  expect('the list has a number with date and time, and 0 of 2 picked', /Pick list #1 · \d+ \w+ · \d+:\d\d [AP]M\s*0 of 2 picked/.test(await page.textContent('#pOpen')));
  await page.click('[data-plprint="' + PL + '"]');
  expect('any list prints again, any time, on A4 with its number', /Pick list #1/.test(await page.textContent('#print-area .sheet h3')) && /A4 portrait/.test(await page.textContent('#page-size')));
  await page.evaluate(() => { location.hash = 'scan'; }); await page.waitForSelector('#scanIn');
  await page.click('[data-act="TAKEOUT"]');
  await page.fill('#paSize', '2109'); await page.click('[data-pa-size="210x90"]'); await page.click('[data-pa-net="' + PA + '"]');
  expect('OUT says the net is on the pick list, already off the box', /On the pick list.*off the box/.test(await page.textContent('.pa-pick')));
  await page.click('[data-pa-add="1"]');
  S = await st();
  expect('OUT 1 of a listed net: only ticks the list, box and stock not taken twice', S.stock[PA] === s1 - 2 && S.shelf[PA_BOX + '|' + PA].qty === 3 && S.picks[PL].lines[PA].picked === 1 && S.log[0].type === 'PICKED' && !S.log[0].loc);
  await page.click('[data-undo]'); await page.click('[data-why="Wrong number"]');
  S = await st();
  expect('undo the pick: list back to 0 picked, box and stock unchanged', S.picks[PL].lines[PA].picked === 0 && S.shelf[PA_BOX + '|' + PA].qty === 3 && S.stock[PA] === s1 - 2);
  await page.click('.pa-same'); await page.click('[data-pa-add="1"]');
  await scan('CMD-CANCEL');
  await page.evaluate(() => { location.hash = 'pick'; }); await page.waitForSelector('#pIn');
  expect('the open list shows 1 of 2 picked', (await page.textContent('#pOpen')).includes('1 of 2 picked'));
  await page.click('[data-plback]'); await page.click('[data-plgo="1"]');
  S = await st();
  expect('not picked → back to stock: +1, back in its box, list all picked, logged as PICKBACK', S.stock[PA] === s1 - 1 && S.shelf[PA_BOX + '|' + PA].qty === 4 && S.picks[PL].state === 'done' && S.log[0].type === 'PICKBACK' && S.log[0].restock === true);
  await page.click('[data-pldone="' + PL + '"]');
  S = await st();
  expect('picking done: who and when shows on the list, no number changes', S.picks[PL].doneBy === 'EMP-06' && S.log[0].type === 'PICKDONE' && S.stock[PA] === s1 - 1 && S.shelf[PA_BOX + '|' + PA].qty === 4 && /Picked/.test(await page.textContent('#pOpen')));

  // Final with "No, don't remove": the list is still made (#2), stock stays; OUT then takes it off stock and ticks it
  await page.fill('#pIn', '210x90 Black 1'); await page.click('#pGo'); await page.click('#pFin'); await page.click('#pKeep');
  S = await st();
  const PL2 = Object.keys(S.picks).find((k) => k !== PL);
  expect("No, don't remove: list #2 is made, stock and box not changed", PL2 && S.picks[PL2].off === false && S.picks[PL2].no === 2 && S.stock[PA] === s1 - 1 && S.shelf[PA_BOX + '|' + PA].qty === 4 && S.log[0].type === 'PICKLIST' && S.log[0].keep === true);
  await page.click('[data-pldel="' + PL2 + '"]');
  expect('Delete list needs a reason first', await page.isDisabled('[data-plmsg="' + PL2 + '"] [data-sa="edit"]'));
  await page.click('[data-plmsg="' + PL2 + '"] [data-sr="Test or mistake"]'); await page.click('[data-plmsg="' + PL2 + '"] [data-sa="edit"]');
  S = await st();
  expect('manager deletes the list and edits again: list gone, its lines are back in the box to change, stock unchanged', !S.picks[PL2] && S.log[0].type === 'PICKDEL' && S.log[0].reason === 'Test or mistake' && /210x90 Black 1/.test(await page.inputValue('#pIn')) && S.stock[PA] === s1 - 1);
  await page.click('#pFin'); await page.click('#pKeep');
  S = await st();
  const PL3 = Object.keys(S.picks).find((k) => k !== PL);
  expect('made again after the undo: number 2 again', S.picks[PL3].no === 2);
  await page.evaluate(() => { location.hash = 'scan'; }); await page.waitForSelector('#scanIn');
  await page.click('[data-act="TAKEOUT"]');
  await page.fill('#paSize', '2109'); await page.click('[data-pa-size="210x90"]'); await page.click('[data-pa-net="' + PA + '"]');
  await page.click('[data-pa-add="1"]');
  S = await st();
  expect("OUT of a net on a \"don't remove\" list: off stock and the box, list ticked", S.stock[PA] === s1 - 2 && S.shelf[PA_BOX + '|' + PA].qty === 3 && S.picks[PL3].state === 'done' && S.log[0].type === 'OUT');
  await scan('CMD-CANCEL');

  // ---- owner 2 Dec 2026: OUT shows the nets still to pick; Picking done closes a list; IN from the top; manager undo from the Scan log ----
  await page.evaluate(() => { location.hash = 'pick'; }); await page.waitForSelector('#pIn');
  await page.fill('#pIn', '210x90 Black 1'); await page.click('#pGo'); await page.click('#pFin'); await page.click('#pYes');
  S = await st();
  const PL4 = Object.keys(S.picks).find((k) => S.picks[k].state !== 'done');
  expect('the new list box is at the top of the Pick list page, the lists below it', await page.evaluate(() => { const a = document.getElementById('pIn'), b = document.getElementById('pOpen'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  await page.evaluate(() => { location.hash = 'scan'; }); await page.waitForSelector('#scanIn');
  await page.click('[data-act="TAKEOUT"]');
  expect('OUT lists the nets still to pick, tap one to fill in size and colour', (await page.textContent('.pa-todo')).includes('210 × 90 Black'));
  await scan('CMD-CANCEL');
  await page.evaluate(() => { location.hash = 'pick'; }); await page.waitForSelector('#pIn');
  const sp = (await st()).stock[PA];
  await page.click('[data-pldone="' + PL4 + '"]');
  expect('Picking done with lines not ticked asks: all picked?', (await page.textContent('[data-plmsg="' + PL4 + '"]')).includes('Did you pick them all?'));
  await page.click('[data-plmsg="' + PL4 + '"] [data-plyes="all"]');
  S = await st();
  expect('Yes, all picked: the list is closed (all ticked), stock not taken twice', S.picks[PL4].state === 'done' && S.picks[PL4].lines[PA].picked === 1 && S.log[0].type === 'PICKDONE' && S.log[0].all === true && S.stock[PA] === sp);
  expect('a closed list moves to Finished today', (await page.textContent('.pl-past summary')).includes('Finished today'));
  await page.evaluate(() => { location.hash = 'scan'; }); await page.waitForSelector('#scanIn');
  await page.click('[data-act="PUTAWAY"]');
  await page.fill('#paSize', '2109'); await page.click('[data-pa-size="210x90"]'); await page.click('[data-pa-net="' + PA + '"]');
  await page.click('[data-pa-topfull="1"]');
  await page.click('[data-act="PUTAWAY"]'); await page.click('[data-act="PUTAWAY"]');
  S = await st();
  const top0 = S.shelf['TOP|' + PA].qty, box0 = S.shelf[PA_BOX + '|' + PA].qty, tot0 = S.stock[PA];
  await page.click('.pa-same'); await page.click('[data-pa-box="' + PA_BOX + '"]').catch(() => {});
  await page.click('[data-pa-add="2"]');
  expect('IN into a box when the top has this net asks where the nets are from', (await page.textContent('#adjust')).includes('Where are these 2 nets from?'));
  await page.click('[data-src="top"]');
  S = await st();
  expect('From the top of the racks: box +2, top −2, total unchanged, logged as MOVE', S.shelf[PA_BOX + '|' + PA].qty === box0 + 2 && S.shelf['TOP|' + PA].qty === top0 - 2 && S.stock[PA] === tot0 && S.log[0].type === 'MOVE');
  await page.click('[data-undo]'); await page.click('[data-why="Wrong number"]');
  S = await st();
  expect('undo the move: box and top back', S.shelf[PA_BOX + '|' + PA].qty === box0 && S.shelf['TOP|' + PA].qty === top0 && S.stock[PA] === tot0);
  await page.click('.pa-same'); await page.click('[data-pa-add="2"]'); await page.click('[data-src="new"]');
  S = await st();
  expect('New stock: box +2 and total +2', S.shelf[PA_BOX + '|' + PA].qty === box0 + 2 && S.stock[PA] === tot0 + 2 && S.log[0].type === 'BOXADD');
  const inId = S.log[0].id;
  await scan('CMD-CANCEL');
  await page.evaluate(() => { location.hash = 'log'; }); await page.waitForSelector('#lgQ');
  await page.fill('#lgQ', '210 90');
  await page.click('[data-lgu="' + inId + '"]');
  await page.click('[data-lgm="' + inId + '"] [data-sr="Wrong number"]'); await page.click('[data-lgm="' + inId + '"] [data-sa="go"]');
  S = await st();
  expect('manager undoes a scan from the Scan log: box and total back, the IN marked undone, reason saved', S.shelf[PA_BOX + '|' + PA].qty === box0 && S.stock[PA] === tot0 && S.log[0].type === 'UNDO' && S.log[0].reason === 'Wrong number' && S.log.find((e) => e.id === inId).undone);
  expect('an undone scan has no Undo button any more', !(await page.$('[data-lgu="' + inId + '"]')));

  // shelf labels: size and colour big, box code small, barcode still there
  await page.evaluate(() => { location.hash = 'print'; }); await page.waitForSelector('#prevL .lbl-loc', { state: 'attached' });
  const lbl = await page.$eval('#prevL .lbl-loc', (e) => ({ size: (e.querySelector('.ll-size') || {}).textContent, col: (e.querySelector('.ll-col') || {}).textContent, code: (e.querySelector('.ll-code') || {}).textContent, bars: !!e.querySelector('svg.bc rect, svg.bc path') }));
  expect('shelf label: size and colour big, box code small, barcode', /\d+×\d+/.test(lbl.size || '') && /BLACK|BROWN|GREY/.test(lbl.col || '') && /-C\d-R\d/.test(lbl.code || '') && lbl.bars);

  // reset to zero: owner only, typed confirmation, everything back to 0
  await page.evaluate(() => { location.hash = 'settings'; }); await page.waitForTimeout(150);
  await page.waitForSelector('#rsGo');
  await page.click('#rsGo');
  expect('reset needs RESET typed first', (await page.textContent('#rsMsg')).includes('Type RESET') && Object.keys((await st()).stock).length > 0);
  await page.fill('#rsTxt', 'reset'); await page.fill('#rsWhy', 'testing'); await page.click('#rsGo');
  S = await st();
  expect('owner reset: every net 0, boxes, counts and put aways cleared, log kept with a RESET line', Object.keys(S.stock).length === 0 && !Object.keys(S.boxes).length && !Object.keys(S.shelf).length && !Object.keys(S.counts).length && S.log[0].type === 'RESET' && S.log.length > 5);

  for (const tab of ['dashboard', 'orders', 'production', 'pick', 'stock', 'racks', 'refill', 'print', 'log', 'people', 'settings']) {
    await page.evaluate((t) => { location.hash = t; }, tab);
    await page.waitForTimeout(150);
  }
  if (errors.length) { failed++; console.log('FAIL  page errors: ' + errors.join(' | ')); }
  else console.log('ok    every tab opens without errors');

  // ---- sign-in: a new phone sees only the sign-in screen; a worker gets floor pages only ----
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.route(/google|googleapis|gstatic/, (r) => r.abort());
  const gets = [];
  await p2.route(/script\.google\.com/, async (r) => {
    const req = r.request();
    if (req.method() === 'POST') {
      const b = JSON.parse(req.postData() || '{}');
      if (b.action === 'login') {
        const ok = b.badge === '7' && b.pin === '1234';
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(ok ? { ok: true, v: 5, token: 'EMP-07.' + (Date.now() + 30 * 864e5) + '.sig', exp: Date.now() + 30 * 864e5, me: { id: 'EMP-07', name: 'Test Stitcher', level: 'Worker' } } : { ok: false, auth: true, error: 'Wrong employee number or PIN. 4 tries left.' }) });
      }
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, saved: (b.events || []).map((e) => e.id), refused: [] }) });
    }
    gets.push(req.url());
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 5, me: { id: 'EMP-07', name: 'Test Stitcher', level: 'Worker' }, stock: {}, batches: [], workers: [{ id: 'EMP-07', name: 'Test Stitcher', role: 'Stitching' }], log: [], rates: {}, boxes: {}, counts: {}, at: new Date().toISOString() }) });
  });
  await p2.goto('file://' + path.join(__dirname, '..', 'index.html') + '#stock');
  await p2.waitForSelector('#siId');
  expect('new phone: sign-in screen, no tabs, no data', await p2.isHidden('#tabs') && !(await p2.$('#scanIn')) && !(await p2.textContent('body')).includes('(sample)'));
  await p2.fill('#siId', '7'); await p2.fill('#siPin', '1111'); await p2.click('#siGo');
  await p2.waitForFunction(() => /tries left/.test(document.getElementById('siMsg').textContent));
  expect('wrong PIN: stays on sign-in with the message', !!(await p2.$('#siId')));
  await p2.fill('#siPin', '1234'); await p2.click('#siGo');
  await p2.waitForSelector('#scanIn');
  expect('right PIN: scan station, name in the top bar', (await p2.textContent('#meChip')).includes('Test Stitcher'));
  expect('reads send the sign-in token, never a key', gets.length > 0 && gets.every((u) => /[?&]t=EMP-07\./.test(u) && !/key=/.test(u)));
  const vis = await p2.$$eval('#tabs a', (as) => as.filter((a) => !a.hidden).map((a) => a.getAttribute('href')).join(' '));
  expect('worker tabs: ' + vis, vis === '#scan #pick #racks #refill #help #feedback');
  expect('worker sees only IN and OUT (no Count, no Box recount, no other actions)', (await p2.$$eval('#acts [data-act]', (a) => a.map((b) => b.dataset.act).join())) === 'PUTAWAY,TAKEOUT');
  await p2.fill('#scanIn', 'CMD-BOXCOUNT'); await p2.press('#scanIn', 'Enter');
  expect('worker CMD-BOXCOUNT refused: box recount is for managers', (await p2.textContent('#fb')).includes('for managers'));
  expect('scan station fits a phone screen', (await p2.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await p2.fill('#scanIn', 'CMD-COUNT'); await p2.press('#scanIn', 'Enter');
  expect('worker CMD-COUNT refused', (await p2.textContent('#fb')).includes('Only a manager'));
  await p2.evaluate(() => { location.hash = 'stock'; });
  await p2.waitForTimeout(100);
  expect('worker opening #stock lands on the scan station', (await p2.evaluate(() => location.hash)) === '#scan' && !!(await p2.$('#scanIn')));
  const S2 = await p2.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  expect('stays signed in for 30 days, PIN not kept on the phone', S2.auth.exp - Date.now() > 29 * 864e5 && !JSON.stringify(S2).includes('1234'));
  const bot = await p2.$$eval('#bnav > a', (as) => as.map((a) => a.getAttribute('href')).join(' '));
  expect('phone: worker bottom bar ' + bot + ', the rest under More', bot === '#scan #pick #racks #help' && (await p2.$$eval('#bMoreP a', (as) => as.map((a) => a.getAttribute('href')).join(' '))) === '#refill #feedback');
  await p2.click('#bMore'); await p2.click('#bSo');
  await p2.waitForSelector('#siId');
  expect('sign out: back to sign-in, employee number remembered', (await p2.inputValue('#siId')) === 'EMP-07' && await p2.isHidden('#tabs'));
  if (errors.length) { failed++; console.log('FAIL  page errors: ' + errors.join(' | ')); }

  // ---- background refresh (every 20 s, and once after opening the app) never wipes what someone is doing (owner, 12 Nov) ----
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p3 = await ctx3.newPage();
  p3.on('pageerror', (e) => errors.push(e.message));
  await p3.clock.install();
  let gets3 = 0, slow = 0;
  await p3.route(/script\.google\.com/, async (r) => {
    const req = r.request();
    if (req.method() === 'POST') { const b = JSON.parse(req.postData() || '{}'); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, saved: (b.events || []).map((e) => e.id), refused: [] }) }); }
    gets3++;
    if (slow) await new Promise((res) => setTimeout(res, slow));
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 8, me: { id: 'EMP-00', name: 'Owner', level: 'Owner' }, stock: { [NET]: gets3 }, batches: [], workers: [{ id: 'EMP-00', name: 'Owner', role: 'Owner', level: 'Owner', active: true, pin: true }, { id: 'EMP-07', name: 'Test Stitcher', role: 'Stitching', level: 'Worker', active: true, pin: true }], log: [], rates: {}, boxes: {}, counts: [], shelf: [], snaps: [], at: new Date().toISOString() }) });
  });
  const own = Object.assign({}, STATE, { settings: { batchSize: '50x25', sheetUrl: 'https://script.google.com/macros/s/TEST/exec' }, auth: { t: 'EMP-00.' + (Date.now() + 864e5) + '.sig', exp: Date.now() + 864e5, id: 'EMP-00', name: 'Owner', level: 'Owner' } });
  await p3.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(own));
  await p3.goto('file://' + path.join(__dirname, '..', 'index.html') + '#racks');
  await p3.waitForSelector('[data-b="' + PICK + '"]'); await p3.clock.runFor(1000);
  const tick = async () => { await p3.clock.runFor(21000); await p3.waitForTimeout(200); };
  await p3.evaluate(() => { document.getElementById('sides').dataset.mark = '1'; });
  await tick();
  expect('refresh: the rack map redraws with new numbers when nobody is using it', !(await p3.$('#sides[data-mark]')));
  await p3.click('[data-b="' + PICK + '"]'); await p3.click('.pop-edit summary'); await p3.fill('#bqQty', '12');
  await tick();
  expect('refresh: an open box with a typed number stays as it is', (await p3.inputValue('#bqQty')) === '12');
  await p3.evaluate(() => { location.hash = 'stock'; }); await p3.waitForSelector('#cntMode');
  await p3.click('#cntMode'); await p3.fill('#tb tr:first-child [data-k=r]', '7');
  await tick();
  expect('refresh: counts being typed on the Stock page stay', (await p3.inputValue('#tb tr:first-child [data-k=r]')) === '7' && !(await p3.$eval('#cntBar', (e) => e.hidden)));
  await p3.click('#cntCancel');
  await p3.evaluate(() => { location.hash = 'people'; }); await p3.waitForSelector('[data-pin="EMP-07"]');
  await p3.click('[data-pin="EMP-07"]'); await p3.fill('td > .pin-in', '12');
  await tick();
  expect('refresh: a PIN being typed on People stays', (await p3.inputValue('td > .pin-in')) === '12');
  // opening the app on a slow line: the first refresh comes back while the worker is already putting away
  slow = 3000;
  await p3.evaluate(() => { location.hash = 'scan'; }); await p3.reload(); await p3.waitForSelector('#scanIn');
  await p3.fill('#scanIn', 'CMD-PUTAWAY'); await p3.press('#scanIn', 'Enter'); await p3.fill('#paSize', '210 9');
  await p3.clock.runFor(4000); await p3.waitForTimeout(300);
  expect('refresh after opening the app does not throw the scan station back to the start', (await p3.inputValue('#paSize').catch(() => 'GONE')) === '210 9');
  await ctx3.close();

  // ---- version 20: a customer changed a sent custom order (Change in the order sheet), left-over nets offered to a new order ----
  {
    const pc = await browser.newPage({ viewport: { width: 390, height: 844 } });
    pc.on('pageerror', (e) => errors.push(e.message));
    const W1 = 'CU-W-100x80-CM-BLACK-3000-C', W2 = 'CU-W-104x80-CM-BLACK-3000-C';
    const ordOut = (code, st, step) => ({ id: 'CW005', net: code === '9100001' ? W1 : W2, qty: 1, created: '2026-12-05T10:00:00.000Z', by: 'Owner', due: '', state: 'open', finished: '', racked: 0, rejected: 0, note: '', purpose: 'Custom', ref: '', lines: [{ net: code === '9100001' ? W1 : W2, qty: 1 }], ready: 0, shipped: 0, wait: false, owed: 0,
      custom: { cw: 1, subs: [Object.assign({ src: 'Website Orders', id: '#9100', key: '9100', off: 0, n0: 1, rep: 0, ship: 'Sat, 5 December, 2026', rows: [50] }, code === '9100001' ? {} : { top: 2, ch: 1, chs: { 9100002: 1 }, nos: { 9100002: 1 }, old: { 9100001: '9100002' } })] },
      nets: [[1, step, st, 'EMP-00', '2026-12-05T11:00:00.000Z', '', 1, 0, ['EMP-00', '', '', '', ''], '', code === '9100001' ? W1 : W2, '', '#9100', code]] });
    let changed = false, sent = null, posted = [];
    const custom = { ok: true, v: 31, admin: false, hold: 1, held: [{ tab: 'Website Orders', row: 60, id: '#9200', ship: 'Mon, 7 December, 2026', total: 2, note: 'Waiting for customer photo', lines: [{ row: 60, door: false, h: '90', w: '60', unit: 'CM', col: 'WHITE', royal: false, qty: 2, vel: '3130' }] }], sent: 0, tabErr: [], tabs: ['Website Orders'], orders: [
      { tab: 'Website Orders', row: 50, id: '#9100', key: '9100', rep: 0, ship: 'Sat, 5 December, 2026', total: 1, lines: [{ row: 50, door: false, h: '104', w: '80', unit: 'CM', col: 'BLACK', royal: false, qty: 1, vel: '3000' }], problems: [],
        change: { cw: 'CW005', ch: 1, changed: [{ code: '9100001', no: 1, was: W1, now: W2, st: 'wait' }], added: [], fewer: 0, ship: null, problems: [], diff: true } },
      { tab: 'Website Orders', row: 51, id: '#9101', key: '9101', rep: 0, ship: 'Sun, 6 December, 2026', total: 1, lines: [{ row: 51, door: false, h: '98', w: '78', unit: 'CM', col: 'BLACK', royal: false, qty: 1, vel: '3000' }], problems: [],
        left: [{ lo: 'LO001', net: W1, need: 'CU-W-98x78-CM-BLACK-3000-C', exact: false, place: 'AL-C1-R1', made: '2026-12-05T10:00:00.000Z', from: '#9000' }] }] };
    await pc.route(/google|googleapis|gstatic/, (r) => (/script\.google\.com/.test(r.request().url()) ? r.fallback() : r.abort()));
    await pc.route(/script\.google\.com/, async (r) => {
      const q = r.request();
      if (q.method() === 'POST') {
        const b = JSON.parse(q.postData() || '{}');
        if (b.action === 'cuschange') { changed = true; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 20, order: ordOut('9100002', 'recv', 1), codes: ['9100002'], ch: 1, changed: [{ code: '9100002', no: 1, was: W1, now: W2 }] }) }); }
        if (b.action === 'cussend') { sent = b.pick; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 20, orders: [], refused: [] }) }); }
        posted = posted.concat(b.events || []);
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, saved: (b.events || []).map((e) => e.id), refused: [] }) });
      }
      if (/custom=1/.test(q.url())) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(changed ? Object.assign({}, custom, { orders: custom.orders.slice(1) }) : custom) });
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 20, me: { id: 'EMP-00', name: 'Owner', level: 'Owner' }, stock: {}, batches: [], workers: [{ id: 'EMP-00', name: 'Owner', role: 'Owner', level: 'Owner', active: true, pin: true }], log: [], rates: {}, boxes: {}, counts: [], shelf: [], snaps: [], picks: [],
        wo: { orders: [changed ? ordOut('9100002', 'recv', 1) : ordOut('9100001', 'recv', 1)], rights: { me: true, ids: [] }, daily: [], left: [] }, at: new Date().toISOString() }) });
    });
    const ownc = Object.assign({}, STATE, { settings: { batchSize: '50x25', sheetUrl: 'https://script.google.com/macros/s/TEST/exec' }, auth: { t: 'EMP-00.' + (Date.now() + 864e5) + '.sig', exp: Date.now() + 864e5, id: 'EMP-00', name: 'Owner', level: 'Owner' } });
    await pc.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.__printed = 0; window.print = () => { window.__printed++; }; }, JSON.stringify(ownc));
    await pc.goto('file://' + path.join(__dirname, '..', 'index.html') + '#orders');
    await pc.waitForTimeout(1500); await pc.evaluate(() => { location.hash = 'scan'; }); await pc.waitForSelector('#scanIn'); await pc.evaluate(() => { location.hash = 'orders'; });
    await pc.waitForSelector('[data-wo-tab="cus"]'); await pc.waitForTimeout(500);
    expect('laptops: Work orders opens on the Orders list; custom orders sit behind their button', await pc.isVisible('.wo-tw') && !(await pc.isVisible('#cusCard')));
    await pc.click('[data-wo-tab="cus"]'); await pc.waitForSelector('[data-cus-chg]'); // the button reads the order sheet straight away
    const cc = await pc.textContent('#cusBox');
    expect('v20 app: a changed order shows Change CH1, what changed and Make new labels', /Change CH1/.test(cc) && /#9100/.test(cc) && /H 100 × W 80[\s\S]*H 104 × W 80/.test(cc) && /1 changed/.test(cc));
    // team ask 30 Dec 2026 (v31): "1 on hold" opens the held orders with the seller note as the reason
    await pc.click('#cusHold'); await pc.waitForSelector('#holdPop');
    const hp = await pc.textContent('#holdPop');
    expect('v31 app: tapping "1 on hold" lists the held order, ship date, size and why (seller note)', /#9200/.test(hp) && /7 Dec/.test(hp) && /H 90 × W 60 CM · White/.test(hp) && /Why:\s*Waiting for customer photo/.test(hp));
    expect('v31 app: the held list fits the phone', (await pc.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await pc.click('#holdPop [data-hx]');
    expect('v31 app: Close shuts the held list', !(await pc.$('#holdPop')));
    expect('v20 app: the card says when to write Change and when Replacement, each with an "i"', /changed size, colour or date: write Change[\s\S]*make again: write Replacement/.test(await pc.textContent('#cusCard')) && !!(await pc.$('#cusCard [data-tip="CUSCHANGE"]')) && !!(await pc.$('#cusCard [data-tip="CUSREPL"]')));
    await pc.click('#cusCard .cus-how [data-tip="CUSREPL"]');
    expect('v20 app: the Replacement "i" says it is not for a size or colour change and the first net stays', /Not for a size or colour change[\s\S]*first net and its label stay/.test(await pc.textContent('#tipPop, .tip-pop, body')));
    await pc.click('[data-tipx="1"].pop-x');
    expect('v20 app: a left-over that fits a new order is offered with where it sits', /Use left-over LO001[\s\S]*trim[\s\S]*AL-C1-R1/.test(cc));
    await pc.click('[data-cus-chg]'); await pc.waitForSelector('[data-od]');
    expect('v20 app: new label printed with CH1; the net was already started, so the manager is asked what production did', /CH1/.test(await pc.$eval('#print-area', (e) => e.textContent)) && /Already started/.test(await pc.textContent('#cusBox')));
    await pc.click('[data-od="0|keep"]'); await pc.fill('[data-odpi="0"]', 'al-c2-r1'); await pc.click('[data-odk="0"]');
    await pc.waitForTimeout(300);
    const qc = await pc.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
    const evs = qc.log.filter((e) => e.type === 'WOSET' || e.type === 'WOLEFT');
    expect('v20 app: Start again, keep the old net: the net goes back to Cutting and the old one is kept at its place', evs.some((e) => e.type === 'WOSET' && e.codes[0] === '9100002' && e.step === 0) && evs.some((e) => e.type === 'WOLEFT' && e.act === 'keep' && e.net === W1 && e.place === 'AL-C2-R1'));
    await pc.waitForSelector('[data-cus-lo]');
    await pc.check('[data-cus-lo]'); await pc.check('[data-cus-tick]'); await pc.click('#cusSend'); await pc.waitForTimeout(400);
    expect('v20 app: sending with the left-over ticked sends its number', sent && sent[0].id === '#9101' && sent[0].lo && sent[0].lo[0] === 'LO001');
    expect('v20 app: the custom order card fits the phone', (await pc.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await pc.close();
  }

  // ---- version 25: Fix pop-up (the sheet changed, Production does not say Change): resolved in the app, Fix rights ----
  for (const who of ['owner', 'fixer']) {
    const pf = await browser.newPage({ viewport: { width: 390, height: 844 } });
    pf.on('pageerror', (e) => errors.push(e.message));
    const A = 'CU-W-100x80-CM-BLACK-3000-C', B = 'CU-W-98x80-CM-BLACK-3000-C', D = 'CU-W-60x50-CM-WHITE-2500-C';
    const ordF = (code, net) => ({ id: 'CW030', net: net, qty: 1, created: '2026-12-05T10:00:00.000Z', by: 'Owner', due: '', state: 'open', finished: '', racked: 0, rejected: 0, note: '', purpose: 'Custom', ref: '', lines: [{ net: net, qty: 1 }], ready: 0, shipped: 0, wait: false, owed: 0,
      custom: { cw: 1, subs: [Object.assign({ src: 'Amazon', id: '406-3191731-0621105', key: '40631917310621105', off: 0, n0: 1, rep: 0, ship: 'Mon, 7 December, 2026', rows: [2440] }, code.endsWith('001') ? {} : { top: 2, ch: 1, chs: { [code]: 1 }, nos: { [code]: 1 } })] },
      nets: [[1, 0, 'recv', 'EMP-00', '2026-12-05T11:00:00.000Z', '', 1, 0, ['', '', '', '', ''], '', net, '', '406-3191731-0621105', code]] });
    const ask = 'The sheet is different from what was sent in CW030, but Production does not say Change.';
    let fixed = [], posted = [];
    const list = () => ({ ok: true, v: 25, admin: false, fix: true, send: who === 'owner', hold: 0, sent: 0, tabErr: [], tabs: ['Amazon'], orders: [
      { tab: 'Amazon', row: 2440, id: '406-3191731-0621105', key: '40631917310621105', rep: 0, ship: 'Tue, 15 December, 2026', total: 1, lines: [{ row: 2440, door: false, h: '98', w: '80', unit: 'CM', col: 'BLACK', royal: false, qty: 1, vel: '3000' }], problems: [ask],
        change: { cw: 'CW030', ch: 1, changed: [{ code: '40631917310621105001', no: 1, was: A, now: B, st: 'recv', step: 0 }], added: [], fewer: 0, ship: { was: 'Mon, 7 December, 2026', now: 'Tue, 15 December, 2026' }, problems: [], diff: true, ask: 1, n: 1 } },
      { tab: 'Website Orders', row: 981, id: '#7572', key: '7572', rep: 0, ship: 'Wed, 16 December, 2026', total: 1, lines: [{ row: 981, door: false, h: '60', w: '50', unit: 'CM', col: 'WHITE', royal: false, qty: 1, vel: '2500' }], problems: [ask.replace('CW030', 'CW031')],
        change: { cw: 'CW031', ch: 1, changed: [], added: [], fewer: 0, ship: { was: 'Mon, 14 December, 2026', now: 'Wed, 16 December, 2026' }, problems: [], diff: true, ask: 1, n: 1 } },
      { tab: 'Website Orders', row: 990, id: '#7600', key: '7600', rep: 0, ship: 'Wed, 16 December, 2026', total: 1, lines: [{ row: 990, door: false, h: '60', w: '50', unit: 'CM', col: 'WHITE', royal: false, qty: 1, vel: '2500' }], problems: [] }].filter((o) => !fixed.includes(o.id)) });
    await pf.route(/google|googleapis|gstatic/, (r) => (/script\.google\.com/.test(r.request().url()) ? r.fallback() : r.abort()));
    await pf.route(/script\.google\.com/, async (r) => {
      const q = r.request();
      if (q.method() === 'POST') {
        const b = JSON.parse(q.postData() || '{}');
        if (b.action === 'cusfix') { posted.push(b); fixed.push(b.id); return r.fulfill({ contentType: 'application/json', body: JSON.stringify(b.act === 'change' ? { ok: true, v: 25, act: 'change', order: ordF('40631917310621105002', B), codes: ['40631917310621105002'], ch: 1, changed: [{ code: '40631917310621105002', no: 1, was: A, now: B }], back: b.recut === 'no' ? ['40631917310621105002'] : [], kept: [] } : { ok: true, v: 25, act: b.act }) }); }
        posted = posted.concat(b.events || []);
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, saved: (b.events || []).map((e) => e.id), refused: [] }) });
      }
      if (/custom=1/.test(q.url())) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(list()) });
      const me = who === 'owner' ? { id: 'EMP-00', name: 'Owner', level: 'Owner' } : { id: 'EMP-07', name: 'Fixer', level: 'Worker' };
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 25, me, stock: {}, batches: [], workers: [{ id: 'EMP-00', name: 'Owner', role: 'Owner', level: 'Owner', active: true, pin: true }, { id: 'EMP-07', name: 'Fixer', role: 'Packing', level: 'Worker', active: true, pin: true }], log: [], rates: {}, boxes: {}, counts: [], shelf: [], snaps: [], picks: [],
        wo: { orders: [ordF('40631917310621105001', A)], rights: who === 'owner' ? { me: true, ids: [], fix: true, fixIds: [] } : { me: false, ids: [], fix: true }, daily: [], left: [] }, at: new Date().toISOString() }) });
    });
    const au = who === 'owner' ? { id: 'EMP-00', name: 'Owner', level: 'Owner' } : { id: 'EMP-07', name: 'Fixer', level: 'Worker' };
    const st = Object.assign({}, STATE, { settings: { batchSize: '50x25', sheetUrl: 'https://script.google.com/macros/s/TEST/exec' }, auth: Object.assign({ t: au.id + '.' + (Date.now() + 864e5) + '.sig', exp: Date.now() + 864e5 }, au) });
    await pf.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(st));
    await pf.goto('file://' + path.join(__dirname, '..', 'index.html') + '#scan');
    await pf.waitForTimeout(1500); await pf.evaluate(() => { location.hash = 'orders'; });
    await pf.waitForSelector('[data-wo-tab="cus"]'); await pf.waitForTimeout(300);
    if (who === 'fixer') expect('v25 app: a worker with Fix rights opens Work orders, no New work order, no Send', !(await pf.$('[data-wo-tab="new"]')) && (await pf.evaluate(() => !document.querySelector('a[href="#orders"]').hidden)));
    await pf.click('[data-wo-tab="cus"]'); await pf.waitForSelector('[data-cus-fix]');
    if (who === 'fixer') { expect('v25 app: Fix rights only: orders cannot be ticked or sent', !(await pf.$('#cusSend')) && !(await pf.$('[data-cus-tick]'))); }
    expect('v25 app (' + who + '): Fix is a button with an "i"', (await pf.$$('[data-cus-fix]')).length === 2 && !!(await pf.$('#cusBox [data-tip="CUSFIX"]')) && /Tap Fix/.test(await pf.textContent('#cusBox')));
    await pf.click('[data-cus-fix]'); await pf.waitForSelector('#cusFixPop .fix-card');
    const pop = await pf.textContent('#cusFixPop');
    expect('v25 app (' + who + '): the pop-up shows sent vs sheet now, the changed parts bold', /Sent[\s\S]*Sheet now/.test(pop) && /H 100 × W 80[\s\S]*H 98/.test(pop) && /7 Dec[\s\S]*15 Dec/.test(pop) && (await pf.$$eval('#cusFixPop .fix-cmp td b', (b) => b.map((x) => x.textContent))).join('|') === 'H 98|15 Dec' && await pf.isDisabled('#fxGo'));
    await pf.click('[data-fa="change"]');
    expect('v25 app (' + who + '): Real change on a started net asks Recut Yes/No; Save waits for it', /already started[\s\S]*Recut it/.test(await pf.textContent('#cusFixPop')) && await pf.isDisabled('#fxGo') && /Customer asked/.test(await pf.textContent('#cusFixPop .chip.on:not([data-fa])')));
    await pf.click('[data-fc="no"]');
    expect('v25 app (' + who + '): No recut says the old net is kept as a left-over', /old net is kept as a left-over/.test(await pf.textContent('#cusFixPop')) && !(await pf.isDisabled('#fxGo')));
    expect('v25 app (' + who + '): the pop-up fits the phone', (await pf.$eval('#cusFixPop .pop-card', (e) => e.scrollWidth <= e.clientWidth + 1)) && (await pf.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await pf.click('#fxGo'); await pf.waitForTimeout(500);
    const f1 = posted.find((b) => b.action === 'cusfix');
    expect('v25 app (' + who + '): sent once: Real change, no recut, the reason', f1 && f1.act === 'change' && f1.recut === 'no' && f1.reason === 'Customer asked' && f1.tab === 'Amazon' && f1.row === 2440);
    expect('v25 app (' + who + '): the CH1 label is printed and the pop-up closes', /CH1/.test(await pf.$eval('#print-area', (e) => e.textContent)) && (await pf.$eval('#cusFixPop', (e) => e.hidden)) && /Change written in the order sheet/.test(await pf.textContent('#cusBox')));
    await pf.waitForSelector('[data-cus-fix]'); await pf.click('[data-cus-fix]'); await pf.waitForSelector('#cusFixPop .fix-card');
    expect('v25 app (' + who + '): date only: one tap, New date is already picked with a reason, no recut question', /Only the ship date changed/.test(await pf.textContent('#cusFixPop')) && !(await pf.$('[data-fc]')) && !(await pf.isDisabled('#fxGo')) && /New date: print 1 new label/.test(await pf.textContent('#fxGo')));
    if (who === 'owner') {
      await pf.click('[data-fa="mistake"]'); await pf.click('#fxGo'); await pf.waitForTimeout(400);
      const f2 = posted.filter((b) => b.action === 'cusfix')[1];
      expect('v25 app: Sheet mistake is sent with its reason, nothing printed', f2 && f2.act === 'mistake' && f2.reason === 'Sheet error' && /kept as sent in CW031/.test(await pf.textContent('#cusBox')));
      await pf.click('[data-wo-tab="list"]');
      await pf.click('.wo-rights:last-of-type summary').catch(() => {});
      const det = await pf.$$('details.wo-rights'); await det[det.length - 1].evaluate((d) => { d.open = true; });
      await pf.selectOption('#woFP', 'EMP-07'); await pf.click('#woFGive'); await pf.waitForTimeout(300);
      const q = await pf.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
      expect('v25 app: a manager gives Fix rights (WOFIXRIGHT, kept until taken away)', q.log.some((e) => e.type === 'WOFIXRIGHT' && e.badge === 'EMP-07' && e.on === true) && /Fixer/.test(await pf.textContent('details.wo-rights:last-of-type')));
      fixed = []; await pf.setViewportSize({ width: 1280, height: 720 }); await pf.click('[data-wo-tab="cus"]'); await pf.click('#cusLoad'); await pf.waitForSelector('[data-cus-fix]');
      await pf.click('[data-cus-fix]'); await pf.waitForSelector('#cusFixPop .fix-card');
      expect('v25 app: on a laptop the pop-up and its Save button are on screen', await pf.evaluate(() => { const b = document.getElementById('fxGo').getBoundingClientRect(); return b.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; }));
    }
    await pf.close();
  }

  // ---- version 23: Amazon orders (hidden: Trial = the owner only). Stickers print in the order the labels were scanned ----
  {
    const pa = await browser.newPage({ viewport: { width: 390, height: 844 } });
    pa.on('pageerror', (e) => errors.push(e.message));
    const nowIso = new Date().toISOString(), later = new Date(Date.now() + 1000).toISOString();
    const rep = (cols, rs) => ({ cols, rows: rs.map((o) => cols.map((c) => o[c] || '')) });
    const WC = ['order-id', 'tracking-id', 'expected-ship-date', 'sku', 'quantity-purchased', 'package-identifier', 'pickup-slot', 'order-item-id', 'verge-of-cancellation', 'verge-of-lateshipment'];
    const UC = ['order-id', 'order-item-id', 'purchase-date', 'promise-date', 'sku', 'quantity-purchased', 'quantity-to-ship', 'ship-service-level', 'is-prime', 'fulfilled-by', 'verge-of-cancellation', 'verge-of-lateshipment'];
    const amzData = { ok: true, v: 24, mode: 'trial', trial: true, owner: true, manage: true, admin: true, check: false, key: 'k'.repeat(64), state: { want: nowIso, got: { W: later, U: later }, seen: nowIso },
      reports: { W: rep(WC, [
        { 'order-id': '171-0000001-0000001', 'tracking-id': 'TRK001', sku: 'MQ-60x90-BK', 'quantity-purchased': '2' },
        { 'order-id': '171-0000002-0000002', 'tracking-id': 'TRK002', sku: 'NYL-BN-10x10-BK', 'quantity-purchased': '1' },
        { 'order-id': '171-0000002-0000002', 'tracking-id': 'TRK002', sku: 'MQ-3x4-WH', 'quantity-purchased': '1' },
        { 'order-id': '403-1234567-7654321', 'tracking-id': 'TRK003', sku: 'MQW-44x31-WH', 'quantity-purchased': '1' }]),
      U: rep(UC, [
        { 'order-id': '171-0000005-0000005', 'order-item-id': '51', 'promise-date': '2026-12-15', sku: 'MQ-60x90-BK', 'quantity-to-ship': '2' },
        { 'order-id': '171-0000006-0000006', 'order-item-id': '61', 'promise-date': '2026-12-15', sku: 'MQ-3x4-WH', 'quantity-to-ship': '1' },
        { 'order-id': '403-1234567-7654321', 'order-item-id': '31', 'promise-date': '2026-12-15', sku: 'MQW-44x31-WH', 'quantity-to-ship': '1' },
        { 'order-id': '171-0000007-0000007', 'order-item-id': '71', 'promise-date': '2026-12-16', sku: 'MQ-50x50-GR', 'quantity-to-ship': '1' }]), P: { cols: [], rows: [] } },
      custom: { '403-1234567-7654321': { tab: 'Amazon', prod: 'Ready', app: 'Sent to production · CW009', lines: [{ h: '44.5', w: '31', unit: 'IN', col: 'WHITE', qty: '1' }] } }, sent: [], hand: [] };
    let posted = [], sendBody = null; const acts = [];
    await pa.route(/google|googleapis|gstatic/, (r) => (/script\.google\.com/.test(r.request().url()) ? r.fallback() : r.abort()));
    await pa.route(/script\.google\.com/, async (r) => {
      const q = r.request();
      if (q.method() === 'POST') {
        const b = JSON.parse(q.postData() || '{}');
        if (b.action === 'amzsend') { sendBody = b; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 24, orders: [{ id: 'AW001', net: 'CU-W-60x90-CM-BLACK-3130-C', qty: 2, created: nowIso, by: 'Owner', due: '', state: 'open', purpose: 'Custom', ref: '', note: 'TRIAL', lines: [{ net: 'CU-W-60x90-CM-BLACK-3130-C', qty: 2 }],
          custom: { cw: 1, amz: 1, trial: 1, subs: [{ src: '@amazon', amz: 1, id: '171-0000005-0000005', key: '17100000050000005', off: 0, n0: 2, rep: 0, ship: '15 Dec 2026', rows: [] }] },
          nets: [[1, 0, 'wait', '', '', '', 1, 0, ['', '', '', '', ''], '', 'CU-W-60x90-CM-BLACK-3130-C', '', '171-0000005-0000005', '17100000050000005001'], [2, 0, 'wait', '', '', '', 1, 0, ['', '', '', '', ''], '', 'CU-W-60x90-CM-BLACK-3130-C', '', '171-0000005-0000005', '17100000050000005002']] }], refused: [] }) }); }
        if (b.action) { acts.push(b); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 24, state: amzData.state, rows: (b.rows || []).length }) }); }
        posted = posted.concat(b.events || []);
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, saved: (b.events || []).map((e) => e.id), refused: [] }) });
      }
      if (/amz=1/.test(q.url())) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(amzData) });
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, v: 24, me: { id: 'EMP-00', name: 'Owner', level: 'Owner' }, stock: {}, batches: [], workers: [{ id: 'EMP-00', name: 'Owner', role: 'Owner', level: 'Owner', active: true, pin: true }], log: [], rates: {}, boxes: {}, counts: [], shelf: [], snaps: [], picks: [],
        wo: { orders: [], rights: { me: true, ids: [] }, daily: [], left: [] }, amz: { access: true, mode: 'trial', manage: true }, at: nowIso }) });
    });
    const own = Object.assign({}, STATE, { settings: { batchSize: '50x25', sheetUrl: 'https://script.google.com/macros/s/TEST/exec' }, auth: { t: 'EMP-00.' + (Date.now() + 864e5) + '.sig', exp: Date.now() + 864e5, id: 'EMP-00', name: 'Owner', level: 'Owner' } });
    await pa.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.__printed = 0; window.print = () => { window.__printed++; }; }, JSON.stringify(own));
    await pa.goto('file://' + path.join(__dirname, '..', 'index.html') + '#scan'); await pa.waitForSelector('#scanIn'); await pa.waitForTimeout(1200);
    await pa.evaluate(() => { location.hash = 'amazon'; }); await pa.waitForSelector('.amz-jobs');
    // owner 19 Dec 2026: a simple page: three jobs, each in 3 steps; files only (no Refresh, no office PC)
    expect('v27.2: Amazon orders opens on three jobs (Make, Pack, Hand over), each with 3 steps, TRIAL shown', /TRIAL/.test(await pa.textContent('h2')) && (await pa.$$('.amz-job')).length === 3 && (await pa.$$('.amz-job .amz-mini i')).length === 9);
    expect('v27.2: no Refresh button and no office PC words anywhere on the page', !/Refresh|office PC/i.test(await pa.textContent('#app')));
    expect('v27.2: the home cards say the files are loaded and what is waiting', /File loaded[\s\S]*nets? to make/.test(await pa.textContent('[data-amz-go="make"]')) && /0 of 3 scanned/.test(await pa.textContent('[data-amz-go="pack"]')));
    await pa.click('[data-amz-go="pack"]'); await pa.waitForSelector('#amzIn');
    expect('v27.2: Pack: step 1 shows the Waiting for pickup file loaded with a big tick (3 parcels), steps numbered 1 2 3', /Waiting for pickup file loaded[\s\S]*3 parcels/.test(await pa.textContent('.amz-step')) && (await pa.$$('.amz-step')).length === 3 && !!(await pa.$('.amz-step.amz-done .amz-tick')));
    await pa.click('[data-tip="AMZPACK"]');
    expect('v27.2: the "i" on the scan step explains the printer order', /First label out of the printer first/.test(await pa.textContent('body')));
    await pa.click('#tipPop button[data-tipx]');
    // every file can be loaded by hand from any PC; a wrong file loads nothing
    const [fc] = await Promise.all([pa.waitForEvent('filechooser'), pa.click('[data-amz-load="W"]')]);
    await fc.setFiles({ name: 'unshipped.txt', mimeType: 'text/plain', buffer: Buffer.from('order-id\torder-item-id\tpromise-date\tsku\tquantity-to-ship\tbuyer-name\n171-0000009-0000009\t9\t2026-12-15\tMQ-60x90-BK\t1\tSecret\n') });
    await pa.waitForFunction(() => /Nothing was loaded/.test(document.body.textContent));
    expect('v24: the Unshipped file chosen for Waiting for pickup is refused, nothing is sent', /looks like the Unshipped orders report/.test(await pa.textContent('#app')) && !acts.some((b) => b.action === 'amzload'));
    for (const c of ['trk003', 'TRK001', 'NOPE99', 'TRK002', 'TRK001']) { await pa.fill('#amzIn', c); await pa.press('#amzIn', 'Enter'); }
    expect('v23: a second scan of the same label is refused, an unknown one shows red', /Already scanned \(#2\)/.test(await pa.textContent('#amzFb')) && (await pa.$$('.amz-list tr.amz-bad')).length === 1 && /3<\/b> scanned = <b>3/.test(await pa.innerHTML('.amz-go')));
    await pa.click('#amzPrint'); await pa.waitForTimeout(300);
    if (await pa.$('#pdfAsk')) await pa.click('#pdfAsk [data-pdf="print"], #pdfAsk button:last-child').catch(() => {});
    const stk = await pa.$$eval('#print-area .lbl-amz', (ls) => ls.map((l) => l.textContent));
    expect('v23: stickers print in exactly the scan order (3, 1, 2), the unknown scan gets none', stk.length === 3 && /TRK003/.test(stk[0]) && /TRK001/.test(stk[1]) && /TRK002/.test(stk[2]));
    expect('v23: a custom order shows its size from the order sheet instead of the MQW item; NYL becomes BC only at the SKU start', /CUSTOM 44.5x31 IN WHITE - Qty - 1/.test(stk[0]) && !/MQW/.test(stk[0]) && /BC-BN-10x10-BK - Qty - 1/.test(stk[2]) && /MQ-3x4-WH - Qty - 1/.test(stk[2]) && /MQ-60x90-BK - Qty - 2/.test(stk[1]));
    await pa.emulateMedia({ media: 'print' });
    const sz = await pa.$eval('#print-area .lbl-amz', (l) => { const r = l.getBoundingClientRect(); return [r.width, r.height]; });
    await pa.emulateMedia({ media: 'screen' });
    expect('v23: a sticker is the Small label, 50 x 25 mm', Math.abs(sz[0] - 189) < 3 && Math.abs(sz[1] - 94.5) < 3);
    expect('v27.2: after printing, step 3 says all 3 stickers are printed and offers a new batch', /All 3 stickers printed/.test(await pa.textContent('.amz-go')) && !!(await pa.$('#amzNew')));
    // owner 23 Dec 2026 (Code.gs v29): every printed sticker is saved (AMZPRINT); a parcel can print its one sticker again;
    // managers see a parcel whose order changed after its sticker was printed
    await pa.waitForTimeout(400);
    const pe = posted.filter((e) => e.type === 'AMZPRINT');
    expect('v29: printing saves one AMZPRINT per parcel with its tracking ID and the sticker text', pe.length === 3 && pe.some((e) => e.trk === 'TRK003' && /CUSTOM 44.5x31 IN WHITE/.test(e.auto)) || (await pa.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')).amzPrinted.length)) === 3);
    expect('v29: no changed parcels right after printing', !(await pa.$('.amz-chg')));
    amzData.custom['403-1234567-7654321'].lines[0].h = '50'; // the order team changed the customer's size after packing
    await pa.reload(); await pa.waitForTimeout(1500); await pa.evaluate(() => { location.hash = 'scan'; }); await pa.evaluate(() => { location.hash = 'amazon'; }); await pa.waitForSelector('.amz-head'); await pa.waitForTimeout(500); // opens once the sign-in check says Amazon orders are open
    const chg = (await pa.$('.amz-chg')) ? await pa.textContent('.amz-chg') : '';
    expect('v29: the custom order changed after printing: managers see that parcel, what the sticker said and what it says now', /1 parcel changed after the sticker was printed/.test(chg) && /403-1234567-7654321/.test(chg) && /44.5x31/.test(chg) && /CUSTOM 50x31 IN WHITE/.test(chg));
    await pa.click('[data-amz-re="TRK003"]'); await pa.waitForTimeout(200);
    const re1 = await pa.$$eval('#print-area .lbl-amz', (ls) => ls.map((l) => l.textContent));
    expect('v29: Print new sticker prints only that parcel, from the order sheet as it is now, and the warning goes', re1.length === 1 && /TRK003/.test(re1[0]) && /CUSTOM 50x31 IN WHITE/.test(re1[0]) && !(await pa.$('.amz-chg')));
    await pa.click('[data-amz-go="pack"]').catch(() => {}); if (!(await pa.$('#amzIn'))) { await pa.click('#amzBack'); await pa.click('[data-amz-go="pack"]'); }
    await pa.waitForSelector('#amzIn');
    await pa.click('[data-amz-one="1"]'); await pa.waitForTimeout(200);
    const re2 = await pa.$$eval('#print-area .lbl-amz', (ls) => ls.map((l) => l.textContent));
    expect('v29: Print again on a Pack line prints that one sticker', re2.length === 1 && /TRK001/.test(re2[0]));
    await pa.fill('#amzIn', 'TRK002'); await pa.press('#amzIn', 'Enter');
    expect('v29: scanning a parcel again offers Print this sticker again', !!(await pa.$('#amzOneAgain')));
    await pa.click('#amzOneAgain'); await pa.waitForTimeout(200);
    const re3 = await pa.$$eval('#print-area .lbl-amz', (ls) => ls.map((l) => l.textContent));
    expect('v29: ... and it prints only that parcel', re3.length === 1 && /TRK002/.test(re3[0]));
    // owner 22 Dec 2026: standard nets bought on Amazon and made to the customer's size (order sheet) print once: sheet lines as CUSTOM,
    // Amazon nets only for what the sheet does not cover; managers see a check when the two do not add up
    const fitT = await pa.evaluate(() => {
      const st = { amzData: { custom: { A: { lines: [{ h: '53', w: '44', unit: 'IN', col: 'GREY', qty: '3' }, { h: '34', w: '23', unit: 'IN', col: 'GREY', qty: '2' }] },
        B: { lines: [{ h: '20', w: '30', unit: 'IN', col: 'BLACK', qty: '3' }] }, C: { lines: [{ h: '60', w: '90', unit: 'CM', col: 'BLACK', qty: '4' }] } } } };
      const X = window.ArmorXAmazon({ S: () => st, esc: (x) => x }), P = (o, its) => ({ order: o, items: its.map(([s, q]) => ({ sku: s, 'quantity-purchased': String(q) })) });
      const a = P('A', [['MQ-60x85-GR', 2], ['MQ-110x135-GR', 3]]), b = P('B', [['MQ-50x75-BK', 3], ['MQ-100x120-BK', 2]]), c = P('C', [['MQ-60x90-BK', 2]]);
      return { a: X.stickerLines(a), b: X.stickerLines(b), c: X.stickerLines(c), ca: X.fitCheck(a), cb: X.fitCheck(b), cc: X.fitCheck(c) };
    });
    expect('v28.5: sheet sizes in inches for standard Amazon nets print once (5 nets, not 10), no check', fitT.a.join('|') === 'CUSTOM 53x44 IN GREY - Qty - 3|CUSTOM 34x23 IN GREY - Qty - 2' && fitT.ca === '');
    expect('v28.5: 3 custom + 2 standard: the standard net the sheet does not cover still prints; managers see the check', fitT.b.join('|') === 'CUSTOM 20x30 IN BLACK - Qty - 3|MQ-100x120-BK - Qty - 2' && /3 custom \+ 2 standard = 5/.test(fitT.cb));
    expect('v28.5: the sheet has more nets than Amazon sold: all sheet lines print, managers see the check', fitT.c.join('|') === 'CUSTOM 60x90 CM BLACK - Qty - 4' && /order sheet has 4 nets, Amazon sold 2/.test(fitT.cc));
    expect('v23: the pack page fits the phone', (await pa.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await pa.click('#amzBack'); await pa.click('[data-amz-go="hand"]'); await pa.waitForSelector('#amzHIn');
    await pa.fill('#amzHIn', 'TRK002'); await pa.press('#amzHIn', 'Enter'); await pa.fill('#amzHIn', 'TRK002'); await pa.press('#amzHIn', 'Enter'); await pa.waitForTimeout(400);
    expect('v23: hand over: 1 of 3, a second scan refused, the scan is saved as an event', /1<\/b> of <b>3/.test(await pa.innerHTML('#amzBody')) && /Already handed over/.test(await pa.textContent('#amzFb')) && posted.filter((e) => e.type === 'AMZHAND' && e.trk === 'TRK002').length === 1);
    await pa.click('#amzBack'); await pa.click('[data-amz-go="make"]'); await pa.waitForSelector('#amzSend');
    const [fc2] = await Promise.all([pa.waitForEvent('filechooser'), pa.click('[data-amz-load="U"]')]);
    await fc2.setFiles({ name: 'unshipped.txt', mimeType: 'text/plain', buffer: Buffer.from('order-id\torder-item-id\tpromise-date\tsku\tquantity-to-ship\tbuyer-name\n171-0000009-0000009\t9\t2026-12-15\tMQ-60x90-BK\t1\tSecret\n') });
    await pa.waitForFunction(() => /file loaded: 1 rows/.test(document.body.textContent));
    const ld = acts.find((b) => b.action === 'amzload');
    expect('v24: the Unshipped file loads on Make, without the buyer name', ld && ld.report === 'UNSHIPPED' && ld.rows.length === 1 && !JSON.stringify(ld).includes('Secret'));
    await pa.waitForSelector('#amzSend');
    const mk = await pa.textContent('#amzBody');
    expect('v23: Make for the first ship date: cm size to make, feet = ready stock, custom order apart, other dates not shown', /60x90 cm Black[\s\S]*Make/.test(mk) && /3x4 ft White[\s\S]*Ready stock/.test(mk) && /Custom/.test(mk) && !/50x50/.test(mk) && /Send 2 nets/.test(mk));
    await pa.click('#amzSend'); await pa.click('#amzSendY'); await pa.waitForTimeout(600);
    expect('v23: Send sends only the ticked make line and prints a TRIAL WINDOW NET label per net', sendBody && sendBody.lines.length === 1 && sendBody.lines[0].order === '171-0000005-0000005' &&
      (await pa.$$eval('#print-area .lbl-cus', (ls) => ls.filter((l) => /TRIAL WINDOW NET/.test(l.textContent) && /3130/.test(l.textContent) && /15 Dec/.test(l.textContent)).length)) === 2);
    expect('v27.2: after sending, step 3 says what was sent', /Sent 2 nets to production as AW001/.test(await pa.textContent('.amz-go')));
    expect('v23: the make page fits the phone', (await pa.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await pa.goto('file://' + path.join(__dirname, '..', 'index.html') + '#help?q=amazon file'); await pa.waitForSelector('#hVer').catch(() => {}); await pa.waitForTimeout(500);
    expect('v27.2: Help answers where to get the Amazon files (for people who can open the page)', /Where do I get the Amazon files/.test(await pa.textContent('#app')));
    await pa.close();
    // a manager on the same sheet in Trial: no page, no tab, and #amazon goes elsewhere
    const pm = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    pm.on('pageerror', (e) => errors.push(e.message));
    await pm.route(/google|googleapis|gstatic/, (r) => (/script\.google\.com/.test(r.request().url()) ? r.fallback() : r.abort()));
    await pm.route(/script\.google\.com/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(r.request().method() === 'POST' ? { ok: true, saved: [], refused: [] } : { ok: true, v: 24, me: { id: 'EMP-06', name: 'Mgr', level: 'Manager' }, stock: {}, batches: [], workers: [], log: [], rates: {}, boxes: {}, counts: [], shelf: [], snaps: [], picks: [], wo: { orders: [], rights: { me: true, ids: [] }, daily: [], left: [] }, amz: null, at: nowIso }) }));
    const mgs = Object.assign({}, STATE, { settings: { batchSize: '50x25', sheetUrl: 'https://script.google.com/macros/s/TEST/exec' }, auth: { t: 'EMP-06.' + (Date.now() + 864e5) + '.sig', exp: Date.now() + 864e5, id: 'EMP-06', name: 'Mgr', level: 'Manager' } });
    await pm.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(mgs));
    await pm.goto('file://' + path.join(__dirname, '..', 'index.html') + '#amazon'); await pm.waitForTimeout(1500);
    expect('v23 trial: a manager never sees Amazon orders (no tab, no More link, the link opens another page)', !(await pm.isVisible('#tabs a[href="#amazon"]')) && !(await pm.$('#tMoreP a[href="#amazon"]')) && !(await pm.$('#amzBody')) && !/Amazon/.test(await pm.textContent('#app')));
    await pm.goto('file://' + path.join(__dirname, '..', 'index.html') + '#help?q=amazon file'); await pm.waitForTimeout(800);
    expect('v27.2 trial: Help shows a manager no Amazon orders answers or topic', !/Where do I get the Amazon files|Amazon orders/.test(await pm.textContent('#app')));
    await pm.close();
  }

  // printouts: big side sign (one per A4 landscape) and the rack layout sheet
  const p4 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p4.on('pageerror', (e) => errors.push(e.message));
  await p4.route(/google|googleapis|gstatic/, (r) => r.abort());
  await p4.addInitScript((s) => { localStorage.setItem('armorx-inv-v1', s); window.print = () => {}; }, JSON.stringify(STATE));
  await p4.goto('file://' + path.join(__dirname, '..', 'index.html') + '#print'); await p4.waitForSelector('#pR');
  expect('setup labels page fits a phone screen', (await p4.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await p4.selectOption('#sSide', 'AR'); await p4.click('#pSB');
  expect('big side sign prints only the chosen side, on A4 landscape', (await p4.$$eval('#print-area .sign.big', (a) => a.map((e) => e.textContent).join('|'))).startsWith('AR185×80') && (await p4.$$('#print-area .sign')).length === 1 && /A4 landscape/.test(await p4.textContent('#page-size')));
  await p4.selectOption('#sSide', ''); await p4.click('#pS');
  const small = await p4.$$eval('#print-area .sign:not(.big)', (a) => a.map((e) => e.textContent));
  expect('small side signs print all 8 (racks A-D), 3 per A4 portrait', small.length === 8 && /A4 portrait/.test(await p4.textContent('#page-size')));
  await p4.click('#pR');
  const sheets = await p4.$$eval('#print-area .rsheet', (a) => a.map((e) => e.querySelectorAll('tbody td').length + ':' + e.querySelector('.rs-side').textContent));
  expect('side sign DR shows its range', small.some((t) => t.startsWith('DR') && t.includes('215×80') && t.includes('220×80')));
  expect('rack layout prints one page per side with 30 boxes each', sheets.join(',') === 'AR,AL,BR,BL,CR,CL,DR,DL'.split(',').map((x) => '30:' + x).join(','));
  expect('rack layout shows AR C1 R3 as 210x100 Black pick box', await p4.$eval('#print-area .rsheet', (e) => { const td = e.querySelectorAll('tbody tr')[2].querySelectorAll('td')[0]; return /210×100/.test(td.textContent) && /Black/.test(td.textContent) && !/BACKUP/.test(td.textContent); }));
  // labels (owner 23 Nov 2026): every label print asks Small 50x25 or Large 101.6x152.4, one label per page, exact page size
  await p4.click('#pL');
  expect('shelf labels ask: Small or Large', /Small[\s\S]*50 × 25 mm[\s\S]*Large[\s\S]*4 × 6 in, landscape/.test(await p4.textContent('#lblAsk')));
  await p4.click('[data-lsz="L"]');
  expect('Large: page 152.4 x 101.6 mm (landscape), no margins, 30 labels', /size:152.4mm 101.6mm;margin:0/.test(await p4.textContent('#page-size')) && (await p4.$$('#print-area.lbl-L .lbl-loc')).length === 30 && !(await p4.$('#lblAsk')));
  await p4.click('#pC'); await p4.click('[data-lsz="S"]');
  expect('Small: page 50.3 x 25.1 mm (the label template)', /size:50.3mm 25.1mm/.test(await p4.textContent('#page-size')) && !(await p4.$('#print-area.lbl-L')));
  await p4.click('#pW');
  expect('the last choice is remembered on this phone', (await p4.getAttribute('[data-lsz="S"]', 'class')).includes('primary'));
  await p4.click('[data-lsz=""]');
  expect('rack layout has no 3-colour boxes', !(await p4.$$eval('#print-area .rsheet', (a) => a.some((e) => /3 bins/.test(e.textContent)))));
  await p4.close();

  // rack change: a box number left under an old 3-colour box moves to the net's new box, totals unchanged
  const p5 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p5.on('pageerror', (e) => errors.push(e.message));
  await p5.route(/google|googleapis|gstatic/, (r) => r.abort());
  const old = JSON.parse(JSON.stringify(STATE));
  old.shelf = Object.assign({}, old.shelf, { 'AL-C2-R5|DN-185x120-BK': { box: 'AL-C2-R5', net: 'DN-185x120-BK', qty: 6 }, 'AR-C1-R1|DN-210x100-BK': { box: 'AR-C1-R1', net: 'DN-210x100-BK', qty: 15 } });
  old.stock = Object.assign({}, old.stock, { 'DN-185x120-BK': 6, 'DN-210x100-BK': 15 });
  await p5.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(old));
  await p5.goto('file://' + path.join(__dirname, '..', 'index.html') + '#stock'); await p5.waitForSelector('#mvCard:not([hidden])');
  const mv = await p5.textContent('#mvCard');
  expect('rack change card lists old boxes and their new box', mv.includes('AL-C2-R5') && mv.includes('AL-C4-R5') && mv.includes('AR-C1-R1') && mv.includes('TOP'));
  await p5.click('#mvGo');
  const S5 = await p5.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  expect('move numbers: new box has them, old box 0, totals unchanged',
    S5.shelf['AL-C4-R5|DN-185x120-BK'].qty === 6 && S5.shelf['AL-C2-R5|DN-185x120-BK'].qty === 0 && S5.stock['DN-185x120-BK'] === 6 &&
    S5.shelf['TOP|DN-210x100-BK'].qty === 15 && S5.shelf['AR-C1-R1|DN-210x100-BK'].qty === 0 && S5.stock['DN-210x100-BK'] === 15);
  expect('move numbers logged as box changes with reason Rack change', S5.log.filter((e) => e.type === 'BOXQTY' && e.reason === 'Rack change').length === 4);
  expect('rack change card is gone once moved', await p5.$eval('#mvCard', (e) => e.hidden));
  await p5.close();

  // help: type a question and the matching answer shows; box codes and sizes answer from the live data; cheat sheet prints on A4
  const p6 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p6.on('pageerror', (e) => errors.push(e.message));
  await p6.route(/google|googleapis|gstatic/, (r) => r.abort());
  const hs = JSON.parse(JSON.stringify(STATE)); hs.auth.level = 'Worker';
  hs.shelf = { 'AL-C5-R3|DN-190x100-BR': { box: 'AL-C5-R3', net: 'DN-190x100-BR', qty: 9 } };
  await p6.addInitScript((s) => { localStorage.setItem('armorx-inv-v1', s); window.print = () => {}; }, JSON.stringify(hs));
  await p6.goto('file://' + path.join(__dirname, '..', 'index.html') + '#help'); await p6.waitForSelector('#hq');
  expect('help page is open to a worker and fits a phone screen', (await p6.isVisible('#bnav a[href="#help"]')) && (await p6.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  const ask = async (q) => { await p6.fill('#hq', q); return p6.$$eval('#hOut details summary', (a) => a.map((e) => e.textContent)); };
  expect('help: "room for 20" finds the box size answer first', /box holds 20/.test((await ask('what does room for 20 mean'))[0] || ''));
  expect('help: "not in a box" answer shows', (await ask('not in a box')).some((x) => /Not in a box/.test(x)));
  expect('help: "how do I undo a mistake" finds undo', /undo/i.test((await ask('how do I undo a mistake'))[0] || ''));
  const boxAns = await ask('al c5 r3'); const boxTxt = await p6.textContent('#hOut details');
  expect('help: a box code tells what is in that box', boxAns[0] === 'Box AL-C5-R3' && /Rack A · left side · column 5 · row 3/.test(boxTxt) && /190x100 Brown/.test(boxTxt) && /in this box 9/.test(boxTxt));
  await ask('210 100 black');
  expect('help: a size shows its boxes', /Size 210x100 Black/.test(await p6.textContent('#hOut summary')) && /AR-C1-R3/.test(await p6.textContent('#hOut details')));
  expect('help: nonsense says no answer found', (await ask('zzqq')).length === 0 && /No answer found/.test(await p6.textContent('#hOut')));
  expect('help shows the app version on this phone', /app version 31\.\d+/.test(await p6.textContent('#hVer')));
  await p6.evaluate(() => { window.ARMORX_TEST_LATEST = '99.1'; location.hash = '#scan'; return true; }).then(() => p6.evaluate(() => { location.hash = '#help'; }));
  await p6.waitForSelector('#hUpd');
  expect('help: a newer app shows Update now', /newer app is ready: version 99\.1/.test(await p6.textContent('#hVer')));
  await p6.evaluate(() => { window.ARMORX_TEST_LATEST = (document.querySelector('#hVer').textContent.match(/has version (\d+\.\d+)/) || [])[1]; location.hash = '#scan'; });
  await p6.evaluate(() => { location.hash = '#help'; }); await p6.waitForSelector('.help-ver-ok');
  expect('help: the latest app says so, no button', /latest app/.test(await p6.textContent('#hVer')) && !(await p6.$('#hUpd')));
  await p6.evaluate(() => { window.ARMORX_TEST_LATEST = null; });
  await p6.click('#hPrint');
  expect('cheat sheet prints on A4 portrait with every section', /A4 portrait/.test(await p6.textContent('#page-size')) && (await p6.$$('#print-area .cheat section')).length === 9);
  await p6.goto('file://' + path.join(__dirname, '..', 'index.html') + '#racks'); await p6.click('[data-b="AL-C5-R3"]');
  expect('rack map box says "holds 20"', /holds 20/.test(await p6.textContent('#boxInfo')));
  await p6.click('#boxInfo a[href^="#help"]'); await p6.waitForSelector('#hq');
  expect('help link from the rack map opens the numbers answer', /numbers mean/.test((await p6.$$eval('#hOut details summary', (a) => a.map((e) => e.textContent)))[0] || ''));
  await p6.close();
  if (errors.length) { failed++; console.log('FAIL  page errors: ' + errors.join(' | ')); }

  // ---- phone: check before saving, "Are you sure?", the "i", top of the racks as full and part boxes, pick list short lines ----
  const p7 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p7.on('pageerror', (e) => errors.push(e.message));
  await p7.route(/google|googleapis|gstatic/, (r) => r.abort());
  const cs = JSON.parse(JSON.stringify(STATE)); cs.settings.noCheck = {};
  cs.stock = { [NET]: 60 }; cs.shelf = { [PICK + '|' + NET]: { box: PICK, net: NET, qty: 13 }, ['TOP|' + NET]: { box: 'TOP', net: NET, qty: 47, parts: [22] } };
  await p7.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(cs));
  await p7.goto('file://' + path.join(__dirname, '..', 'index.html') + '#scan'); await p7.waitForSelector('#scanIn');
  const S7 = () => p7.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  const top7 = async () => (await S7()).shelf['TOP|' + NET];
  expect('manager sees IN, OUT and Box recount, each with an "i"', (await p7.$$eval('#acts [data-act]', (a) => a.map((b) => b.dataset.act).join())) === 'PUTAWAY,TAKEOUT,BOXCOUNT' && (await p7.$$('#acts .ibtn')).length === 3);
  await p7.click('#acts [data-tip="IN"]');
  expect('the "i" opens three short lines', (await p7.isVisible('#tipPop')) && (await p7.$$('#tipPop .tip-l')).length === 3);
  await p7.click('#tipPop button[data-tipx]');
  expect('OK closes it', await p7.isHidden('#tipPop'));
  expect('check before saving is on by default', await p7.isChecked('#cfmTg'));
  await p7.click('[data-act="TAKEOUT"]'); await p7.fill('#paSize', '18590'); await p7.click('[data-pa-size="185x90"]'); await p7.click('[data-pa-net="' + NET + '"]');
  expect('OUT shows what is on top as boxes', (await p7.textContent('.pa-top-now')).includes('1 full box + 1 part box (22) = 47'));
  await p7.click('[data-pa-add="2"]');
  let cf = (await p7.textContent('.cfm')).replace(/\s+/g, ' ');
  expect('check before saving: shows box 13 → 11 and total 60 → 58, nothing saved yet', /13 → 11/.test(cf) && /60 → 58/.test(cf) && (await S7()).stock[NET] === 60);
  await p7.click('[data-cfm="0"]');
  expect('Back: nothing saved', (await S7()).stock[NET] === 60);
  await p7.click('[data-pa-add="2"]'); await p7.click('[data-cfm="1"]');
  expect('Yes, save: box 11, stock 58', (await S7()).stock[NET] === 58 && (await S7()).shelf[PICK + '|' + NET].qty === 11);
  await p7.click('.pa-same'); await p7.click('[data-pa-toppart="22"]');
  cf = (await p7.textContent('.cfm')).replace(/\s+/g, ' ');
  expect('OUT the part box of 22: check shows the top before and after', cf.includes('1 full box + 1 part box (22) = 47 → 1 full box = 25'));
  await p7.click('[data-cfm="1"]');
  expect('saved: top 25 with no part box, stock 36', (await top7()).qty === 25 && !((await top7()).parts || []).length && (await S7()).stock[NET] === 36);
  await p7.click('[data-undo]'); await p7.click('[data-why="Wrong number"]');
  expect('undo brings the part box of 22 back', (await top7()).qty === 47 && ((await top7()).parts || []).join() === '22' && (await S7()).stock[NET] === 58);
  await p7.click('.pa-same'); await p7.fill('#paTopQty', '3'); await p7.click('[data-pa-topother]'); await p7.click('[data-cfm="1"]');
  expect('OUT 3 nets from the top: the part box of 22 becomes 19', (await top7()).qty === 44 && ((await top7()).parts || []).join() === '19');
  await p7.click('.cfm-tg label');
  expect('check before saving switched off for this person', !(await p7.isChecked('#cfmTg')) && (await S7()).settings.noCheck['EMP-06'] === true);
  await p7.click('[data-act="PUTAWAY"]'); await p7.click('.pa-same');
  await p7.click('[data-pa-add="1"]');
  expect('IN asks where the nets are from (this net has nets on top)', (await p7.textContent('#adjust')).includes('From the top of the racks'));
  await p7.click('[data-src="new"]');
  expect('check off: IN +1 saves at once', !(await p7.$('.cfm')) && (await S7()).shelf[PICK + '|' + NET].qty === 12);
  await p7.click('.pa-same'); await p7.fill('#paQty', '80'); await p7.click('[data-pa-other]'); await p7.click('[data-src="new"]');
  expect('a very high number still asks "Are you sure?", even with the check off', /Are you sure/.test(await p7.textContent('.cfm')) && (await S7()).shelf[PICK + '|' + NET].qty === 12);
  await p7.click('[data-cfm="1"]');
  expect('no limit: Yes saves 80 more in the box (92)', (await S7()).shelf[PICK + '|' + NET].qty === 92);
  await p7.click('.pa-same'); await p7.fill('#paTopN', '2'); await p7.click('[data-pa-topfull]');
  await p7.click('.pa-same'); await p7.fill('#paTopQty', '14'); await p7.click('[data-pa-topother]');
  expect('IN on top: 2 full boxes, then a part box of 14: 44 + 50 + 14 = 108', (await top7()).qty === 108 && ((await top7()).parts || []).join() === '19,14');
  expect('scan station fits the phone with the top block open', (await p7.click('.pa-same'), (await p7.evaluate(() => document.documentElement.scrollWidth)) <= 390));
  const stock7 = (await S7()).stock[NET];
  await p7.evaluate(() => { location.hash = 'pick'; }); await p7.waitForSelector('#pIn');
  await p7.fill('#pIn', '185x90 Black 100'); await p7.click('#pGo');
  expect('pick list: 100 wanted, 92 in the box: short, says what is on top', /1 line is short/.test(await p7.textContent('.pl-short')) && /108/.test(await p7.textContent('.pl-short')));
  expect('the top covers the short line: pick 92 from the box + 8 from the top box, no choice needed, no Send to production', /Pick 92 from the box \+ 8 from the top box/.test(await p7.textContent('.pl-short')) &&
    /primary/.test(await p7.getAttribute('[data-pchoice="' + NET + '|keep"]', 'class')) && !(await p7.$('[data-pprod]')) && /Pick 92 from the box \+ 8 from the top box/.test(await p7.textContent('#pOut .sheet')));
  await p7.click('#pFin');
  expect('Final goes straight to the question (the top covers the line)', !!(await p7.$('#pYes')));
  await p7.click('#pNo');
  await p7.click('[data-pchoice="' + NET + '|cut"]');
  expect('cut: the list says 92', /92/.test(await p7.textContent('#pOut')));
  await p7.click('#pFin'); await p7.click('#pYes');
  expect('Final takes 92 off stock (not 100) and off the pick box at once', (await S7()).stock[NET] === stock7 - 92 && (await S7()).shelf[PICK + '|' + NET].qty === 0);
  await p7.evaluate(() => { location.hash = 'racks'; }); await p7.waitForSelector('[data-b="' + PICK + '"]');
  await p7.click('[data-b="' + PICK + '"]'); await p7.click('.pop-edit summary');
  await p7.click('[data-seg="full"]'); await p7.fill('#bqFull', '5');
    expect('manager edit of full boxes: preview shows before → after and the new total', /3 full boxes \+ 2 part boxes \(19, 14\) = 108 → 5 full boxes \+ 2 part boxes \(19, 14\) = 158/.test(await p7.textContent('#bqPrev')));
  await p7.selectOption('#bqWhy', { index: 1 }); await p7.click('#bqSave');
  expect('saved: 5 full boxes on top, part boxes kept', (await top7()).qty === 158 && ((await top7()).parts || []).join() === '19,14');
  await p7.waitForSelector('#boxInfo:not([hidden]) .pop-edit'); await p7.click('.pop-edit summary'); await p7.click('[data-seg="part"]');
  await p7.click('#bqTChips [data-rm="0"]'); await p7.fill('#bqTAdd', '9'); await p7.click('#bqTAddB');
  await p7.selectOption('#bqWhy', { index: 1 }); await p7.click('#bqSave');
  expect('part boxes changed: 19 off, 9 on: 125 + 14 + 9 = 148', (await top7()).qty === 148 && ((await top7()).parts || []).join() === '14,9');
  await p7.waitForSelector('#boxInfo:not([hidden]) .pop-tot');
    expect('the list is already off the box, so the pop-up has no pick list line and still adds up, no warning', !(await p7.$('#boxInfo .pop-warn')) && !/On the pick list/.test(await p7.textContent('#boxInfo')));
  expect('the pop-up lines add up to the total', await p7.$eval('#boxInfo', (e) => e.querySelector('.pop-tot b').textContent === e.querySelector('.pl.sum b').textContent));
  expect('rack pop-up fits the phone', (await p7.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  // pick list short -> production (owner 2 Dec 2026): nothing in the box or on top, a manager sends nets to production in one tap
  const SN7 = 'DN-230x140-BR', woOf7 = async () => Object.values((await S7()).wo.orders).filter((o) => o.net === SN7);
  await p7.evaluate(() => { location.hash = 'pick'; }); await p7.waitForSelector('#pIn');
  await p7.fill('#pIn', '230x140 Brown 4'); await p7.click('#pGo');
  expect('short with nothing on top: "Pick 0 now, 4 short" and Send to production 25 / 50 / other', /Pick 0 now, 4 short/.test(await p7.textContent('.pl-short')) && (await p7.$$('[data-pprod]')).length === 3 && !!(await p7.$('.pls-q')));
  expect('pick list with Send to production fits the phone', (await p7.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  if (process.env.SHOT_DIR) await p7.screenshot({ path: process.env.SHOT_DIR + '/short.png', fullPage: true });
  await p7.click('[data-pprod="' + SN7 + '|25"]');
  let wo7 = await woOf7();
  expect('25 (1 box): a rack work order, labels not printed, 4 owed; the line says it was sent', wo7.length === 1 && wo7[0].qty === 25 && wo7[0].wait && wo7[0].owed === 4 && wo7[0].purpose === 'Rack' && /25.*sent to production/.test(await p7.textContent('.pl-short')) && (await S7()).log[0].type === 'WOSHORT');
  expect('sent: the line is set to what is there (removed, nothing in the box)', /Removed · 25 sent to production/.test(await p7.textContent('#pOut .sheet')));
  await p7.fill('#pIn', '230x140 Brown 3'); await p7.click('#pGo');
  await p7.fill('#pq-' + SN7, '0'); await p7.click('[data-pprod="' + SN7 + '|q"]');
  expect('other number: 0 is refused', /1 to 1000/.test(await p7.textContent('[data-pprodmsg="' + SN7 + '"]')));
  await p7.fill('#pq-' + SN7, '10'); await p7.click('[data-pprod="' + SN7 + '|q"]');
  wo7 = await woOf7();
  expect('the same size again before its labels are printed joins the same order: 35 nets, 7 owed', wo7.length === 1 && wo7[0].qty === 35 && wo7[0].owed === 7);
  await p7.evaluate(() => { location.hash = 'dashboard'; }); await p7.waitForSelector('.wo-wnote');
  expect('dashboard: Labels to print names the order', /Labels to print:.*230x140 Brown 35/.test(await p7.textContent('.wo-wnote')));
  if (process.env.SHOT_DIR) await p7.screenshot({ path: process.env.SHOT_DIR + '/dash.png' });
  await p7.evaluate(() => { location.hash = 'orders'; }); await p7.waitForSelector('.wo-wait');
  expect('Work orders: Labels to print shows the order with 7 owed', /230x140 Brown · 35 nets · 7 owed/.test((await p7.textContent('.wo-wait')).replace(/\s+/g, ' ')));
  // label printing with a timeline (owner 19 Dec 2026, Code.gs v28): Today, 7 days, 1 month, 6 months; take back any time
  await p7.click('.wo-rights summary'); await p7.selectOption('#woRP', 'EMP-07'); await p7.click('[data-wo-rgive="7"]');
  { const s = await S7(), ev = s.log.find((e) => e.type === 'WORIGHT' && e.badge === 'EMP-07');
    expect('label printing for 7 days: one tap, saved with the days, the list says until when', ev && ev.on === true && ev.days === 7 && /Test Stitcher[\s\S]*\(until /.test(await p7.textContent('.wo-rights'))); }
  if (!(await p7.isVisible('[data-wo-rtake="EMP-07"]'))) await p7.click('.wo-rights summary');
  await p7.click('[data-wo-rtake="EMP-07"]');
  expect('take back: the person no longer has label printing', !/\(until /.test(await p7.textContent('.wo-rights')) && (await S7()).log.some((e) => e.type === 'WORIGHT' && e.badge === 'EMP-07' && e.on === false));
  await p7.click('[data-wo-lbl="' + wo7[0].id + '"]'); await p7.waitForSelector('#print-area .lbl-wo', { state: 'attached' });
  await p7.waitForTimeout(600); // let the print step and its save finish before the test edits the saved data (no size question to wait on now)
  wo7 = await woOf7();
  expect('Print: 35 labels, the order no longer waits, WOPRINTED is logged', (await p7.$$('#print-area .lbl-wo')).length === 35 && !wo7[0].wait && (await S7()).log[0].type === 'WOPRINTED' && !(await p7.$('.wo-wait')));
  await Promise.all([p7.waitForEvent('load'), p7.evaluate((id) => { const s = JSON.parse(localStorage.getItem('armorx-inv-v1')); [1, 2].forEach((k) => { s.wo.orders[id].nets[k].step = 5; }); localStorage.setItem('armorx-inv-v1', JSON.stringify(s)); location.hash = 'scan'; location.reload(); }, wo7[0].id)]); // wait for the reload, not the old page
  await p7.waitForSelector('#scanIn');
  await p7.fill('#scanIn', wo7[0].id + '-01/35'); await p7.press('#scanIn', 'Enter');
  expect('rack-in card says "7 owed, ship first"', /7 owed, ship first/.test(await p7.textContent('.wo-owed')));
  await p7.click('[data-wo-box="TOP"]');
  expect('after rack-in: "7 owed, ship first"', /7 owed, ship first/.test(await p7.textContent('#fb')));
  await p7.fill('#scanIn', wo7[0].id + '-02/35'); await p7.press('#scanIn', 'Enter'); await p7.click('[data-wo-box="TOP"]');
  expect('the next net: "6 owed, ship first"', /6 owed, ship first/.test(await p7.textContent('#fb')));
  await p7.close();

  // ---- door work orders (owner 23 Nov 2026): make an order, labels, one button per step, rack-in into stock, undo, problems ----
  const p8 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p8.on('pageerror', (e) => errors.push(e.message));
  await p8.route(/google|googleapis|gstatic/, (r) => r.abort());
  const ws = JSON.parse(JSON.stringify(STATE)); ws.stock = {}; ws.shelf = {}; ws.batches = {};
  await p8.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(ws));
  await p8.goto('file://' + path.join(__dirname, '..', 'index.html') + '#orders'); await p8.waitForSelector('#woNew');
  const S8 = () => p8.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  const WN = 'DN-210x120-BK';
  await p8.fill('#woSize', '210x120'); await p8.selectOption('#woCol', 'Black'); await p8.fill('#woQty', '2'); await p8.click('#woMakeB');
  await p8.waitForSelector('#print-area .lbl-wo', { state: 'attached' });
  expect('work order labels print straight on the Small roll: no size question, page 50.3 x 25.1 mm', !(await p8.$('#lblAsk')) && /size:50.3mm 25.1mm/.test(await p8.textContent('#page-size')));
  const wl = await p8.$$eval('#print-area .lbl-wo', (l) => l.map((e) => ({ net: e.querySelector('.wl-net').textContent, code: e.querySelector('.wl-code').textContent, bars: !!e.querySelector('svg.bc rect, svg.bc path') })));
  expect('work order: 2 labels, one per net: size + colour, barcode, code and date (day first, DDMMYY)', wl.length === 2 && wl[0].net === '210x120 BLACK' && /^WOMQD001-01\/2\d{6}$/.test(wl[0].code) && wl[0].bars && wl[0].code.slice(-6) === (() => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return p(d.getDate()) + p(d.getMonth() + 1) + String(d.getFullYear()).slice(2); })() && (await p8.getAttribute('#print-area', 'class')) === 'lbl-S');
  // one order with many sizes (v14): paste a list, it becomes the lines of ONE order, for an FBA shipment
  expect('after making an order the Orders list shows, with the new order open', await p8.isVisible('.wo-tw') && await p8.isVisible('#woDetail') && !(await p8.isVisible('#woNew')));
  await p8.click('[data-wo-tab="new"]'); await p8.click('.wo-paste summary'); await p8.fill('#woPaste', '210x120 Grey 3, 205x90 BRW 4\nnonsense 5'); await p8.click('#woCheck');
  expect('paste a list: 2 lines added to the order, 1 left out', /2 lines added/.test(await p8.textContent('#woPrev')) && /1 line cannot be read/.test(await p8.textContent('#woPrev')) && (await p8.$$('.wo-lines [data-wo-rm]')).length === 2);
  expect('one order, all the labels', (await p8.textContent('#woMakeB')) === 'Make 1 order and print 7 labels');
  await p8.selectOption('#woPur', 'FBA');
  expect('FBA asks for the shipment ID', await p8.isVisible('#woRef'));
  await p8.fill('#woRef', 'FBA15TEST'); await p8.fill('#woNote', 'Test shipment');
  await p8.click('#woMakeB'); await p8.waitForSelector('#print-area .lbl-wo', { state: 'attached' });
  let w8 = await S8();
  expect('the pasted list makes ONE order WOMQD002: 7 nets in 2 sizes, for FBA FBA15TEST', !w8.wo.orders.WOMQD003 && w8.wo.orders.WOMQD002.qty === 7 && w8.wo.orders.WOMQD002.lines.length === 2 && w8.wo.orders.WOMQD002.purpose === 'FBA' && w8.wo.orders.WOMQD002.ref === 'FBA15TEST' && w8.wo.orders.WOMQD002.note === 'Test shipment');
  const wl2 = await p8.$$eval('#print-area .lbl-wo', (l) => l.map((e) => ({ net: e.querySelector('.wl-net').textContent, code: e.querySelector('.wl-code span').textContent })));
  expect('each label shows its own size and colour, numbered over the whole order', wl2.length === 7 && wl2[0].net === '210x120 GREY' && wl2[0].code === 'WOMQD002-01/7' && wl2[3].net === '205x90 BROWN' && wl2[6].code === 'WOMQD002-07/7');
  await p8.evaluate(() => { location.hash = 'scan'; }); await p8.waitForSelector('#scanIn');
  const scan8 = async (c) => { await p8.fill('#scanIn', c); await p8.press('#scanIn', 'Enter'); await p8.waitForTimeout(60); return p8.textContent('#fb'); };
  const C1 = 'WOMQD001-01/2';
  await scan8(C1);
  expect('first-time help: one plain line says what to tap, with an "i"', /Got this net for Cutting\? Tap Received/.test(await p8.textContent('.wo-help')) && !!(await p8.$('.wo-help [data-tip="WORECV"]')));
  expect('a net label shows only its next step: one button, Cutting: received', (await p8.$$('[data-wo]')).length === 1 && (await p8.textContent('[data-wo]')) === 'Cutting: received' && /Waiting for Cutting/.test(await p8.textContent('.wo-now')));
  await p8.click('[data-wo]');
  expect('tap: saved, the card closes, scan the next net', /Cutting: received/.test(await p8.textContent('#fb')) && !(await p8.$('.wo-card')) && (await S8()).wo.orders.WOMQD001.nets[1].st === 'recv');
  await scan8(C1);
  expect('scanned again: now Cutting: done', (await p8.textContent('[data-wo]')) === 'Cutting: done');
  await p8.click('[data-wo]');
  for (let k = 1; k < 5; k++) { await scan8(C1); await p8.click('[data-wo]'); await scan8(C1); await p8.click('[data-wo]'); }
  await scan8(C1);
  const box8 = await p8.textContent('.wo-card .pa-loc');
  expect('rack-in: the app shows the box for the net', box8 === 'CL-C4-R1' && /Scan the box label/.test(await p8.textContent('#fb')));
  expect('a wrong box is refused', /Wrong box/.test(await scan8('AL-C1-R1')) && (await S8()).wo.orders.WOMQD001.nets[1].st === 'wait');
  await scan8(box8);
  w8 = await S8();
  expect('box scanned: the net is on the rack, stock +1 and the box +1 (like IN)', w8.wo.orders.WOMQD001.nets[1].st === 'racked' && w8.stock[WN] === 1 && w8.shelf[box8 + '|' + WN].qty === 1);
  expect('every person\'s step is kept on the net', w8.wo.orders.WOMQD001.nets[1].db.every((x) => x === 'EMP-06'));
  await p8.click('[data-undo]'); await p8.click('[data-why="Wrong box"]');
  w8 = await S8();
  expect('undo rack-in: stock and box back, the net waits for Rack-in again', w8.stock[WN] === 0 && !w8.shelf[box8 + '|' + WN] && w8.wo.orders.WOMQD001.nets[1].st === 'wait' && w8.wo.orders.WOMQD001.nets[1].step === 5);
  await scan8(C1); await p8.click('[data-wo-box="TOP"]');
  w8 = await S8();
  expect('box full: tap to put it on top of the rack', w8.shelf['TOP|' + WN].qty === 1 && w8.stock[WN] === 1);
  await scan8(C1);
  expect('a net on the rack has nothing more to scan', /On the rack, on top of the rack/.test(await p8.textContent('.wo-now')) && !(await p8.$('[data-wo]')));
  const C2 = 'WOMQD001-02/2';
  await scan8(C2); await p8.click('[data-wo]'); await scan8(C2); await p8.click('[data-wo]'); await scan8(C2);
  await p8.click('[data-wo-prob]');
  expect('problem: reject, or send back to an earlier step', !!(await p8.$('[data-wo-rej]')) && (await p8.$$('[data-wo-back]')).length === 1);
  await p8.click('[data-wo-back="0"]'); await p8.click('[data-why="Cut wrong"]');
  w8 = await S8();
  expect('sent back to Cutting for rework, with the reason', w8.wo.orders.WOMQD001.nets[2].step === 0 && w8.wo.orders.WOMQD001.nets[2].rw === 1 && w8.wo.orders.WOMQD001.nets[2].note === 'Cut wrong');
  await scan8(C2); await p8.click('[data-wo-prob]'); await p8.click('[data-wo-rej]'); await p8.click('[data-why="Torn or damaged"]');
  w8 = await S8();
  expect('rejected: the order is done (1 on the rack, 1 rejected)', w8.wo.orders.WOMQD001.nets[2].st === 'rejected' && w8.wo.orders.WOMQD001.state === 'done');
  await p8.evaluate(() => { location.hash = 'orders'; }); await p8.waitForSelector('#woTabs');
  await p8.click('[data-wo-f="all"]'); await p8.click('[data-wo-open="WOMQD001"]');
  await p8.click('[data-wo-rp="2"]');
  expect('reprint: a new label -R2, Small only (no size question)', /WOMQD001-02\/2-R2/.test(await p8.textContent('#print-area')) && (await p8.getAttribute('#print-area', 'class')) === 'lbl-S' && !(await p8.$('#lblAsk')));
  await p8.evaluate(() => { location.hash = 'scan'; }); await p8.waitForSelector('#scanIn');
  expect('the old label stops working', /Old label/.test(await scan8(C2)));
  expect('the new label works', /Rejected/.test(await scan8(C2 + '-R2')));
  // after Packing: the FBA order's net is Ready (not in stock), then Shipped; a worker can send one to the top instead
  const F1 = 'WOMQD002-01/7', F2 = 'WOMQD002-02/7', GN8 = 'DN-210x120-GR';
  for (const c of [F1, F2]) for (let k = 0; k < 5; k++) { await scan8(c); await p8.click('[data-wo]'); await scan8(c); await p8.click('[data-wo]'); }
  await scan8(F1);
  expect('packed FBA net: the card says Ready for FBA with the shipment ID, a first-time line and an "i"', /Ready for FBA/.test(await p8.textContent('.wo-card .pa-go')) && (await p8.textContent('.wo-card .pa-loc')) === 'FBA15TEST' && /does not go into stock/.test(await p8.textContent('.wo-help')) && !!(await p8.$('.wo-help [data-tip="WOREADY"]')) && (await p8.textContent('[data-wo]')) === 'Ready for FBA FBA15TEST');
  await p8.click('[data-wo]');
  w8 = await S8();
  expect('Ready: the net is kept apart for FBA, stock does not change', w8.wo.orders.WOMQD002.nets[1].st === 'ready' && w8.wo.orders.WOMQD002.nets[1].dest === 'FBA' && !(w8.stock[GN8] > 0) && w8.log.some((e) => e.type === 'WOSTEP' && e.act === 'READY' && e.dest === 'FBA'));
  await scan8(F2); await p8.click('[data-wo-where]');
  expect('going somewhere else: the worker picks from 5 places', (await p8.$$('[data-wo-dest]')).length === 5);
  await p8.click('[data-wo-dest="Top"]'); await p8.click('[data-wo-box="TOP"]');
  w8 = await S8();
  expect('sent to the top instead: that net is in stock', w8.wo.orders.WOMQD002.nets[2].st === 'racked' && w8.stock[GN8] === 1);
  await scan8(F1);
  expect('a ready net: Shipped button with a first-time line and an "i"', (await p8.textContent('[data-wo]')) === 'Shipped' && !!(await p8.$('.wo-help [data-tip="WOSHIP"]')) && !!(await p8.$('[data-wo-move]')));
  await p8.evaluate(() => { location.hash = 'dashboard'; }); await p8.waitForSelector('.wo-apart');
  expect('dashboard: Packed, not in stock: Ready for FBA FBA15TEST, 1 net', /Ready for FBA FBA15TEST: 1 net/.test(await p8.textContent('.wo-apart')));
  await p8.evaluate(() => { location.hash = 'scan'; }); await p8.waitForSelector('#scanIn');
  await scan8(F1); await p8.click('[data-wo]');
  w8 = await S8();
  expect('Shipped: the net is closed, stock unchanged', w8.wo.orders.WOMQD002.nets[1].st === 'shipped' && w8.stock[GN8] === 1);
  await p8.evaluate(() => { location.hash = 'orders'; }); await p8.waitForSelector('#woTabs'); await p8.click('[data-wo-tab="list"]'); await p8.click('[data-wo-open="WOMQD002"]');
  expect('order: readiness per size (2 of 7 ready) and where it goes', /2 of 7 nets ready/.test(await p8.textContent('.wo-ready')) && (await p8.$$('.wo-per tbody tr')).length === 2 && /Goes to FBA FBA15TEST/.test(await p8.textContent('#woDetail')));
  await p8.click('#woDestB'); await p8.fill('#woDR', 'FBA16NEW'); await p8.fill('#woDN', 'Moved to next truck'); await p8.click('#woDGo'); await p8.waitForSelector('#woDetail:not([hidden])');
  w8 = await S8();
  expect('manager changes where the order goes: new shipment ID and comment, sent to the sheet', w8.wo.orders.WOMQD002.ref === 'FBA16NEW' && w8.wo.orders.WOMQD002.note === 'Moved to next truck' && w8.log.some((e) => e.type === 'WODEST' && e.ref === 'FBA16NEW' && e.comment === 'Moved to next truck'));
  await p8.click('[data-wo-bulk="RECV"][data-k="0"]');
  w8 = await S8();
  expect('manager: whole order received at Cutting in one tap', Object.values(w8.wo.orders.WOMQD002.nets).filter((x) => x.step === 0).every((x) => x.st === 'recv'));
  const wide8 = await p8.evaluate(() => { const W = document.documentElement.clientWidth; return document.documentElement.scrollWidth <= 390 ? '' : ' (too wide: ' + [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > W + 1).slice(0, 6).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right)).join(', ') + ')'; });
  expect('work orders page fits the phone' + wide8, !wide8);
  await p8.evaluate(() => { location.hash = 'production'; }); await p8.waitForSelector('.wo-board');
  expect('production page shows where nets pile up (5 at Cutting, all in work)', /^5\s*Cutting\s*0 waiting · 5 in work/.test(await p8.textContent('.wo-col.pile')));
  expect('production page fits the phone', (await p8.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  // Check a box (owner 26 Nov 2026): read only. Scan or type a box, a size or a net label and see the same summary as the Rack map
  await p8.evaluate(() => { location.hash = 'scan'; }); await p8.waitForSelector('#chkS');
  const before8 = await S8();
  await p8.click('#chkS'); await p8.waitForSelector('#chk:not([hidden]) #chkIn');
  await p8.fill('#chkIn', '210 12');
  expect('check: part of a size shows the matching sizes', (await p8.$$eval('#chkPick [data-chk-size]', (a) => a.map((e) => e.textContent))).includes('210x120'));
  await p8.click('#chkPick [data-chk-size="210x120"]');
  expect('check: a size shows its three colours', (await p8.$$('#chkPick [data-chk-net]')).length === 3);
  await p8.click('#chkPick [data-chk-net="DN-210x120-GR"]');
  const ck1 = await p8.textContent('#chk');
  expect('check: the same summary as the Rack map (total, boxes, top, adds up) plus in production by step', /Total in stock/.test(ck1) && /Pick box/.test(ck1) && /On top of the racks/.test(ck1) && /Adds up to/.test(ck1) && /In production/.test(ck1) && /Cutting \d/.test(ck1) && !(await p8.$('#chk .pop-edit')));
  expect('check: the lines add up to the total', await p8.$eval('#chk', (e) => e.querySelector('.pop-tot b').textContent === e.querySelector('.pl.sum b').textContent));
  const box8c = await p8.$eval('#chk .pop-h .small b', (e) => e.textContent);
  await p8.click('[data-chk-next]'); await p8.fill('#chkIn', box8c.toLowerCase()); await p8.press('#chkIn', 'Enter');
  expect('check: Next, then a typed box code shows that box', /this box/.test(await p8.textContent('#chk')) && (await p8.textContent('#chk .pop-h .small b')) === box8c);
  await p8.click('[data-chk-next]'); await p8.fill('#chkIn', 'WOMQD002-01/7'); await p8.press('#chkIn', 'Enter');
  const ck2 = await p8.textContent('#chk');
  expect('check: a net label shows where the net and its order are', /Order WOMQD002/.test(ck2) && /Now/.test(ck2) && /Where the order/.test(ck2) && !!(await p8.$('#chk .btn[data-chk-net]')));
  await p8.click('#chk .btn[data-chk-net]');
  expect('check: from the net to its size in stock', /Total in stock/.test(await p8.textContent('#chk')));
  await p8.click('[data-chk-next]'); await p8.fill('#chkIn', 'EMP-06'); await p8.press('#chkIn', 'Enter');
  expect('check: a badge is not a box label', /badge/.test(await p8.textContent('#chkMsg')));
  await p8.fill('#chkIn', 'TOP'); await p8.press('#chkIn', 'Enter');
  expect('check: TOP asks for the size', /Type the size/.test(await p8.textContent('#chkMsg')));
  expect('check fits the phone', (await p8.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  const after8 = await S8();
  expect('check never changes stock, boxes or the log, and sends nothing', JSON.stringify(after8.stock) === JSON.stringify(before8.stock) && JSON.stringify(after8.shelf) === JSON.stringify(before8.shelf) && after8.log.length === before8.log.length && (after8.queue || []).length === (before8.queue || []).length);
  await p8.click('#chk [data-popx]');
  expect('check: Close goes back to the Scan station', await p8.$eval('#chk', (e) => e.hidden) && !!(await p8.$('#scanIn')));
  await p8.evaluate(() => { location.hash = 'racks'; }); await p8.waitForSelector('#chkR');
  await p8.click('#chkR'); await p8.fill('#chkIn', '210x120'); await p8.press('#chkIn', 'Enter');
  expect('check from the Rack map: typing a whole size shows the colours', (await p8.$$('#chkPick [data-chk-net]')).length === 3);
  await p8.click('#chk [data-popx]');
  // close many orders at once (team 30 Dec 2026): tick, Mark ticked complete, a warning card, a reason, type CLOSE, then Yes. Stock unchanged
  await p8.evaluate(() => { location.hash = 'orders'; }); await p8.waitForSelector('#woTabs'); await p8.click('[data-wo-f="all"]');
  const stc8 = JSON.stringify((await S8()).stock);
  await p8.check('[data-wo-tick="WOMQD001"]'); await p8.check('[data-wo-tick="WOMQD002"]'); await p8.click('#woCloseSel');
  const ctx = await p8.textContent('.wo-delc');
  expect('close many: the card shows the nets per step, says stock does not change and skips an order with nothing left', /Mark 1 order complete/.test(ctx) && /5 at Cutting/.test(ctx) && /Stock does not change/.test(ctx) && /Skipped.*WOMQD001/.test(ctx) && !!(await p8.$('#woCmType')));
  await p8.click('#woCmGo');
  expect('close many: a reason is needed', /Pick why/.test(await p8.textContent('#woCmMsg')));
  await p8.selectOption('#woCmWhy', 'Shipped'); await p8.click('#woCmGo');
  expect('close many: refused until CLOSE is typed', /Type CLOSE/.test(await p8.textContent('#woCmMsg')) && (await S8()).wo.orders.WOMQD002.state !== 'done');
  await p8.fill('#woCmType', 'close'); await p8.click('#woCmGo');
  w8 = await S8();
  expect('close many: the order is done, its 5 nets completed by hand, stock unchanged, one WOCLOSE sent with the reason', w8.wo.orders.WOMQD002.state === 'done' && Object.values(w8.wo.orders.WOMQD002.nets).filter((x) => x.st === 'closed').length === 5 &&
    JSON.stringify(w8.stock) === stc8 && w8.log.filter((e) => e.type === 'WOCLOSE' && e.order === 'WOMQD002' && e.reason === 'Shipped').length === 1 && !w8.log.some((e) => e.type === 'WOCLOSE' && e.order === 'WOMQD001'));
  expect('close many: fits the phone', (await p8.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  // delete work orders (owner 23 Nov 2026, v13): see what is in them, a reason, racked nets off stock
  const st8 = (await S8()).stock[WN] || 0;
  await p8.check('[data-wo-tick="WOMQD001"]'); await p8.click('#woDelSel');
  const dtx = await p8.textContent('.wo-delc');
  expect('delete: shows where the nets are first (1 on the rack, 1 rejected) and offers to take the racked net off stock', /1 on the rack/.test(dtx) && /1 rejected/.test(dtx) && /Take the 1 racked net off stock/.test(dtx) && await p8.isChecked('#woDelStock'));
  await p8.click('#woDelGo');
  expect('delete: a reason is needed', /Pick why/.test(await p8.textContent('#woDelMsg')) && !!(await S8()).wo.orders.WOMQD001);
  await p8.selectOption('#woDelWhy', 'Test orders'); await p8.click('#woDelGo');
  w8 = await S8();
  expect('delete: the order is gone, the racked net is off stock, and it is sent to the sheet with the reason', !w8.wo.orders.WOMQD001 && (w8.stock[WN] || 0) === st8 - 1 && w8.log.some((e) => e.type === 'WODELETE' && e.orders.join() === 'WOMQD001' && e.reason === 'Test orders' && e.stockOff === true));
  await p8.click('#woDelAll');
  expect('clear all: asks to type DELETE and offers numbers from WOMQD001 again', !!(await p8.$('#woDelType')) && !!(await p8.$('#woDelNo')));
  await p8.selectOption('#woDelWhy', 'Test orders'); await p8.click('#woDelGo');
  expect('clear all: refused until DELETE is typed', /Type DELETE/.test(await p8.textContent('#woDelMsg')));
  await p8.fill('#woDelType', 'delete'); await p8.click('#woDelGo');
  w8 = await S8();
  expect('clear all: no work orders left', Object.keys(w8.wo.orders).length === 0 && w8.log.some((e) => e.type === 'WODELETE' && e.all === true && e.restart === true));
  expect('work orders page with delete fits the phone', (await p8.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await p8.close();

  // ---- custom size orders (owner 2 Dec 2026, v17): Small labels only, barcode = order number + net number, window steps ----
  const p9 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p9.on('pageerror', (e) => errors.push(e.message));
  await p9.route(/google|googleapis|gstatic/, (r) => r.abort());
  const cn = (no, net) => ({ no, step: 0, st: 'wait', by: '', at: '', box: '', label: 1, rw: 0, db: ['', '', '', '', ''], note: '', net, dest: '', ref: '' });
  const WIN = 'CU-W-116x112-CM-GREY-4690-C', DOOR = 'CU-D-197x100-CM-BROWN-0-R', AWIN = 'CU-W-44.5x31-IN-WHITE-3962-C';
  const cs9 = JSON.parse(JSON.stringify(STATE)); cs9.stock = {}; cs9.shelf = {}; cs9.batches = {};
  cs9.wo = { rights: { me: true, ids: [] }, daily: [], orders: {
    C6128: { id: 'C6128', net: 'MIX', qty: 3, created: '2026-12-02T10:00:00.000Z', by: 'Test Picker', due: '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0, note: '', purpose: 'Custom', ref: '#6128',
      lines: [{ net: WIN, qty: 2 }, { net: DOOR, qty: 1 }], nets: { 1: cn(1, WIN), 2: cn(2, WIN), 3: cn(3, DOOR) }, custom: { src: 'Website Orders', id: '#6128', key: '6128', off: 0, rep: 0, ship: 'Thu, 3 December, 2026', rows: [421, 422, 423] } },
    C40319704324673143: { id: 'C40319704324673143', net: AWIN, qty: 1, created: '2026-12-02T10:00:00.000Z', by: 'Test Picker', due: '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0, note: '', purpose: 'Custom', ref: '403-1970432-4673143',
      lines: [{ net: AWIN, qty: 1 }], nets: { 1: cn(1, AWIN) }, custom: { src: 'Amazon', id: '403-1970432-4673143', key: '40319704324673143', off: 0, rep: 0, ship: 'Thu, 3 December, 2026', rows: [2228] } },
    // version 18: one CW order with 3 customer orders inside, each net with its own barcode
    CW001: { id: 'CW001', net: 'MIX', qty: 4, created: '2026-12-02T13:00:00.000Z', by: 'Test Picker', due: '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0, note: '3 customer orders · 1 door, 3 windows', purpose: 'Custom', ref: '',
      lines: [{ net: WIN, qty: 2 }, { net: DOOR, qty: 1 }, { net: AWIN, qty: 1 }],
      nets: { 1: Object.assign(cn(1, WIN), { code: '6200001', ref: '#6200' }), 2: Object.assign(cn(2, WIN), { code: '6200002', ref: '#6200' }), 3: Object.assign(cn(3, DOOR), { code: '6201001', ref: '#6201' }), 4: Object.assign(cn(4, AWIN), { code: '40311111112222222003', ref: '403-1111111-2222222' }) },
      custom: { cw: 1, subs: [{ src: 'Website Orders', id: '#6200', key: '6200', off: 0, n0: 2, rep: 0, ship: 'Thu, 3 December, 2026', rows: [430] }, { src: 'Website Orders', id: '#6201', key: '6201', off: 0, n0: 1, rep: 0, ship: 'Fri, 4 December, 2026', rows: [431] },
        { src: 'Amazon', id: '403-1111111-2222222', key: '40311111112222222', off: 2, n0: 1, rep: 1, ship: 'Fri, 4 December, 2026', rows: [2300] }] } },
    // version 20: the customer changed #6300 after it was sent: its net has a new barcode and a CH1 label; the old label 6300001 is dead
    CW002: { id: 'CW002', net: WIN, qty: 1, created: '2026-12-05T13:00:00.000Z', by: 'Test Picker', due: '', state: 'open', finished: '', racked: 0, rejected: 0, ready: 0, shipped: 0, note: '1 customer order · 1 window', purpose: 'Custom', ref: '',
      lines: [{ net: WIN, qty: 1 }], nets: { 1: Object.assign(cn(1, WIN), { code: '6300002', ref: '#6300' }) },
      custom: { cw: 1, subs: [{ src: 'Website Orders', id: '#6300', key: '6300', off: 0, n0: 1, rep: 0, ship: 'Mon, 7 December, 2026', rows: [440], top: 2, ch: 1, chs: { 6300002: 1 }, nos: { 6300002: 1 }, old: { 6300001: '6300002' } }] } } },
    left: [{ id: 'LO001', net: WIN, from: '#6000', code: '6000001', made: '2026-12-05T10:00:00.000Z', place: 'AL-C1-R1', note: '' }] };
  await p9.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(cs9));
  await p9.goto('file://' + path.join(__dirname, '..', 'index.html') + '#orders'); await p9.waitForSelector('#woTabs');
  const S9 = () => p9.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  expect('custom order in the list: customer order number and its sizes', /Custom #6128/.test(await p9.textContent('.wo-tbl')));
  await p9.click('[data-wo-open="C6128"]'); await p9.click('#woPrAll');
  // owner 23 Dec 2026: one Print button; doors and windows in one order first ask Both, Doors or Windows
  const pk9 = await p9.$$eval('#kindAsk [data-pk]', (b) => b.map((x) => x.textContent));
  expect('Print on an order with door and window nets asks Both, Doors or Windows (with counts), nothing printed yet', pk9.length === 4 && /Both3 labels/.test(pk9[0]) && /Doors1 door label/.test(pk9[1]) && /Windows2 window labels/.test(pk9[2]) && !(await p9.$$('#print-area .lbl-cus')).length);
  await p9.click('#kindAsk [data-pk="door"]');
  const dl9 = await p9.$$eval('#print-area .lbl-cus', (l) => l.map((e) => e.textContent));
  expect('Doors prints only the door label', dl9.length === 1 && /DOOR NET/.test(dl9[0]));
  // team ask 30 Dec 2026: the pop-up stays open after Doors, marked printed, so Windows is one more tap; Done closes it
  expect('after Doors the pop-up stays open: Doors marked printed, Cancel is now Done', !!(await p9.$('#kindAsk')) && /Printed/.test(await p9.textContent('#kindAsk [data-pk="door"]')) && (await p9.textContent('#kindAsk .pop-x')) === 'Done');
  await p9.click('#kindAsk [data-pk="win"]');
  const wl9 = await p9.$$eval('#print-area .lbl-cus', (l) => l.map((e) => e.textContent));
  expect('Windows prints only the 2 window labels, in their usual order', wl9.length === 2 && wl9.every((t) => /CUSTOM WINDOW NET/.test(t)) && /1[/]3/.test(wl9[0]) && /2[/]3/.test(wl9[1]));
  expect('after Windows too the pop-up stays until Done', !!(await p9.$('#kindAsk')) && /Printed/.test(await p9.textContent('#kindAsk [data-pk="win"]')));
  await p9.click('#kindAsk .pop-x');
  expect('Done closes the pop-up', !(await p9.$('#kindAsk')));
  await p9.click('#woPrAll'); await p9.click('#kindAsk [data-pk="both"]');
  expect('Both prints everything and closes the pop-up', !(await p9.$('#kindAsk')));
  expect('custom labels print straight on the Small roll (no Large)', !(await p9.$('#lblAsk')) && (await p9.getAttribute('#print-area', 'class')) === 'lbl-S');
  const cl9 = await p9.$$eval('#print-area .lbl-cus', (l) => l.map((e) => ({ t: e.textContent, bars: !!e.querySelector('svg.bc rect, svg.bc path'), fits: e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1 })));
  expect('3 custom labels: title, order number, net number, size with unit, colour, ship date, velcro for windows', cl9.length === 3 && /CUSTOM WINDOW NET/.test(cl9[0].t) && /#6128/.test(cl9[0].t) && /1\/3/.test(cl9[0].t) && /H 116 × W 112 CM · GREY/.test(cl9[0].t) && /3 Dec/.test(cl9[0].t) && !/031226/.test(cl9[0].t) && !/Ship|Velcro/.test(cl9[0].t) && /4690/.test(cl9[0].t) && cl9.every((x) => x.bars));
  expect('a Premium door label says PREMIUM DOOR NET and has no velcro', /PREMIUM DOOR NET/.test(cl9[2].t) && !/4690|Velcro/.test(cl9[2].t));
  expect('everything fits on the 50 x 25 mm label', cl9.every((x) => x.fits));
  await p9.click('[data-wo-open="C40319704324673143"]'); await p9.click('#woPrAll');
  const bw = await p9.$eval('#print-area .lbl-cus svg.bc', (e) => parseFloat(e.style.width) + 2 * parseFloat(e.style.paddingLeft));
  expect('an Amazon order number fits as a barcode with its quiet zones, at full size (' + bw.toFixed(1) + ' mm)', bw <= 47 && (await p9.$eval('#print-area .lbl-cus', (e) => e.scrollWidth <= e.clientWidth + 1)));
  await p9.evaluate(() => { location.hash = 'scan'; }); await p9.waitForSelector('#scanIn');
  const scan9 = async (c) => { await p9.fill('#scanIn', c); await p9.press('#scanIn', 'Enter'); await p9.waitForTimeout(60); return p9.textContent('#fb'); };
  const btn9 = async () => ((await p9.$('[data-wo]')) ? p9.textContent('[data-wo]') : '');
  await scan9('6128001');
  expect('scan a custom label: the net shows with its order number', /#6128 · net 1\/3/.test(await p9.textContent('.wo-code')) && (await btn9()) === 'Cutting: received');
  await p9.click('[data-wo]'); await scan9('6128001'); await p9.click('[data-wo]'); await scan9('6128001');
  expect('a window net: after Cutting comes Stitching', (await btn9()) === 'Stitching: received');
  await p9.click('[data-wo]'); await scan9('6128001'); await p9.click('[data-wo]'); await scan9('6128001');
  expect('after Stitching comes Packing (no Stitch sides or Final finishing)', (await btn9()) === 'Packing: received');
  await p9.click('[data-wo]'); await scan9('6128001'); await p9.click('[data-wo]'); await scan9('6128001');
  expect('packed: Ready to ship, and no other place to pick', /Ready for shipping/.test(await btn9()) && !(await p9.$('[data-wo-where]')));
  await p9.click('[data-wo]');
  let w9 = await S9();
  expect('ready: kept for the customer, never in stock', w9.wo.orders.C6128.nets[1].st === 'ready' && w9.wo.orders.C6128.nets[1].dest === 'Custom' && !Object.keys(w9.stock).length && w9.log.some((e) => e.type === 'WOSTEP' && e.act === 'READY' && e.dest === 'Custom'));
  await scan9('6128003'); await p9.click('[data-wo]'); await scan9('6128003'); await p9.click('[data-wo]'); await scan9('6128003');
  expect('a door net goes through the door steps (Stitch base next)', (await btn9()) === 'Stitch base: received');
  expect('an unknown custom number is not a net', /not a net on this phone/.test(await scan9('9999999001')));
  expect('custom order pages fit the phone', (await p9.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  // version 18: one CW work order holds many customer orders
  await p9.evaluate(() => { location.hash = 'orders'; }); await p9.waitForSelector('#woTabs');
  expect('CW001 in the list: customer orders, doors and windows counted', /Custom · 3 customer orders · 1 door, 3 windows/.test(await p9.textContent('.wo-tbl')));
  await p9.click('[data-wo-open="CW001"]');
  const cwRows = await p9.$$eval('.wo-nets tbody tr td:first-child code', (l) => l.map((e) => e.textContent));
  expect('CW001 nets show their customer order and net number', cwRows.join('|') === '#6200 · net 1/2|#6200 · net 2/2|#6201 · net 1/1|403-1111111-2222222 · net 1/1');
  await p9.click('#woPrAll'); if (await p9.$('#kindAsk')) await p9.click('#kindAsk [data-pk="both"]');
  const cw9 = await p9.$$eval('#print-area .lbl-cus', (l) => l.map((e) => e.textContent));
  expect('CW001 prints 4 labels, each with its own order number and net number (a replacement says R1)', cw9.length === 4 && /#6200/.test(cw9[0]) && /1\/2/.test(cw9[0]) && /#6201/.test(cw9[2]) && /PREMIUM DOOR NET/.test(cw9[2]) && /R1/.test(cw9[3]) && /1\/1/.test(cw9[3]) && /4 Dec/.test(cw9[3]));
  // the blank label at the end (pilot 2 Dec 2026: 12 labels gave 13): on paper only the labels take space
  await p9.emulateMedia({ media: 'print' });
  const pr9 = await p9.evaluate(() => ({ pad: getComputedStyle(document.body).paddingBottom, bnav: document.body.classList.contains('has-bnav'), other: [...document.body.children].filter((e) => e.id !== 'print-area' && getComputedStyle(e).display !== 'none').map((e) => e.tagName + '#' + e.id), h: document.body.scrollHeight, lbl: document.querySelector('#print-area').scrollHeight }));
  await p9.emulateMedia({ media: 'screen' });
  expect('printing on a phone: no space after the last label (the bottom bar\'s room is not printed)', pr9.bnav && pr9.pad === '0px' && !pr9.other.length && pr9.h <= pr9.lbl + 1);
  await p9.evaluate(() => { location.hash = 'scan'; }); await p9.waitForSelector('#scanIn');
  await scan9('40311111112222222003');
  expect('scan a CW net by its barcode: its customer order and net number', /403-1111111-2222222 · net 1\/1/.test(await p9.textContent('.wo-code')) && (await btn9()) === 'Cutting: received');
  await p9.click('[data-wo]');
  expect('the scan is saved with the barcode', (await S9()).log.some((e) => e.type === 'WOSTEP' && e.code === '40311111112222222003' && e.act === 'RECV') && (await S9()).wo.orders.CW001.nets[4].st === 'recv');
  // a customer cancels one net: a manager takes it out
  await p9.evaluate(() => { location.hash = 'orders'; }); await p9.waitForSelector('#woTabs');
  await p9.click('[data-wo-open="CW001"]');
  await p9.click('[data-wo-out="2"]');
  expect('take out asks why and says the order goes from 4 to 3', /goes from 4 to 3 nets/.test(await p9.textContent('#woFix')));
  await p9.click('#woFix [data-sr="Customer cancelled"]'); await p9.click('#woFix [data-sa="go"]');
  w9 = await S9();
  expect('one net taken out: CW001 has 3 nets, the change goes to the sheet with its barcode and reason', w9.wo.orders.CW001.qty === 3 && !w9.wo.orders.CW001.nets[2] && w9.log.some((e) => e.type === 'WONETDEL' && e.order === 'CW001' && e.codes[0] === '6200002' && e.reason === 'Customer cancelled'));
  await p9.click('[data-wo-open="CW001"]'); await p9.click('[data-wo-out="3"]');
  expect('the last net of a customer order: it goes back to the order sheet', /last net of #6201/.test(await p9.textContent('#woFix')));
  await p9.click('#woFix [data-sr="Customer cancelled"]'); await p9.click('#woFix [data-sa="go"]');
  w9 = await S9();
  expect('a customer order with no net left leaves CW001', w9.wo.orders.CW001.qty === 2 && w9.wo.orders.CW001.custom.subs.length === 2 && /2 customer orders/.test(await p9.textContent('.wo-tbl')));
  expect('CW pages fit the phone', (await p9.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  // version 20: a changed custom order: the label says CH1 with the same net number; the old label says which label to use
  await p9.click('.wo-idl[data-wo-open="CW002"]'); await p9.click('#woPrAll'); if (await p9.$('#kindAsk')) await p9.click('#kindAsk [data-pk="both"]');
  const ch9 = await p9.$$eval('#print-area .lbl-cus', (l) => l.map((e) => e.textContent));
  expect('a changed net prints with CH1, its own net number 1/1 and the new ship date', ch9.length === 1 && /CH1/.test(ch9[0]) && /1\/1/.test(ch9[0]) && /7 Dec/.test(ch9[0]));
  expect('left-over custom nets are listed for managers with where they sit', /LO001[\s\S]*AL-C1-R1/.test(await p9.textContent('.lo-card')));
  await p9.evaluate(() => { location.hash = 'scan'; }); await p9.waitForSelector('#scanIn');
  expect('the old label of a changed net says it changed and which label to use', /Changed[\s\S]*CH1[\s\S]*6300002/.test(await scan9('6300001')));
  expect('the old label message has an "i" that says what to do', !!(await p9.$('#fb [data-tip="CUSOLD"]')));
  await scan9('6300002');
  expect('the CH1 label scans as that net', /#6300 · net 1\/1/.test(await p9.textContent('.wo-code')));
  await p9.evaluate(() => { location.hash = 'orders'; }); await p9.waitForSelector('#woTabs');
  // team 6 Dec 2026: the date and the roll size were cut off at the label edges: on paper they sit at least 2 mm in from the sides
  await p9.click('.wo-idl[data-wo-open="CW001"]'); await p9.click('#woPrAll'); if (await p9.$('#kindAsk')) await p9.click('#kindAsk [data-pk="both"]');
  await p9.emulateMedia({ media: 'print' });
  const edge9 = await p9.evaluate(() => { const mm = 96 / 25.4; return [...document.querySelectorAll('#print-area .lbl-cus')].map((l) => { const b = l.getBoundingClientRect(); return [...l.querySelectorAll('.cl-date,.cl-vel')].map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.left - b.left, b.right - r.right, b.bottom - r.bottom) / mm; }); }).flat(); });
  await p9.emulateMedia({ media: 'screen' });
  expect('custom labels: date and roll size at least 2 mm in from the label edges', edge9.length >= 2 && edge9.every((d) => d >= 2));
  // team 6 Dec 2026: the order number opens the order; Mark complete (manager) closes the nets left, stock unchanged
  const st9 = JSON.stringify((await S9()).stock);
  await p9.click('.wo-idl[data-wo-open="CW001"]');
  expect('tap the order number: the order opens', /CW001/.test(await p9.textContent('#woDetail h3')));
  await p9.click('#woDone1');
  expect('Mark complete asks why and says stock does not change', /Stock does not change/.test(await p9.textContent('#woFix')));
  await p9.click('#woFix [data-sr="Made without scanning"]'); await p9.click('#woFix [data-sa="go"]');
  w9 = await S9();
  expect('order marked complete: the nets left are completed by hand, the order is done, stock unchanged, sent to the sheet', w9.wo.orders.CW001.state === 'done' && Object.values(w9.wo.orders.CW001.nets).filter((x) => x.st === 'closed').length >= 1 &&
    Object.values(w9.wo.orders.CW001.nets).every((x) => x.st !== 'wait' && x.st !== 'recv') && JSON.stringify(w9.stock) === st9 && w9.log.some((e) => e.type === 'WOCLOSE' && e.order === 'CW001' && e.reason === 'Made without scanning'));
  await p9.close();
  // ---- labels as PDF on a phone (owner 3 Dec 2026): the phone print screen shows A4, so phones get a PDF at the exact label size ----
  // served over http (as on GitHub Pages) so the app can read its own print rules
  const http = require('http'), fs = require('fs'), zlib = require('zlib'), root = path.join(__dirname, '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root)) { r.writeHead(403); r.end(); return; }
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': /\.js$/.test(f) ? 'text/javascript' : /\.css$/.test(f) ? 'text/css' : /\.html$/.test(f) ? 'text/html' : 'application/octet-stream' }); r.end(d); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, acceptDownloads: true });
  const pp = await phone.newPage();
  pp.on('pageerror', (e) => errors.push(e.message));
  await pp.route(/google|googleapis|gstatic/, (r) => r.abort());
  const ps = JSON.parse(JSON.stringify(cs9));
  await pp.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.__printed = 0; window.print = () => { window.__printed++; }; }, JSON.stringify(ps));
  const pdfOf = async (click) => { const [dl] = await Promise.all([pp.waitForEvent('download'), pp.click(click)]); return { name: dl.suggestedFilename(), buf: fs.readFileSync(await dl.path()) }; };
  const pages = (buf) => { // [{w, h (pt), W, H (dots), bits}] read back from the PDF
    const t = buf.toString('latin1'), out = [], re = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g; let m;
    while ((m = re.exec(t))) out.push({ w: +m[1], h: +m[2] });
    const ir = /\/Width (\d+) \/Height (\d+) \/ImageMask true .*?\/Length (\d+)( \/Filter \/FlateDecode)? >>\nstream\n/g; let i = 0;
    while ((m = ir.exec(t))) { const st = m.index + m[0].length, raw = buf.subarray(st, st + +m[3]); Object.assign(out[i++], { W: +m[1], H: +m[2], bits: m[4] ? zlib.inflateSync(raw) : raw }); }
    return out;
  };
  const decode = (pg, k) => pp.evaluate(({ W, H, bits, k }) => { // read the barcode at printer resolution (8 dots per mm), like the scanner does
    const row = Math.ceil(W / 8), w = Math.floor(W / k), h = Math.floor(H / k), c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = x * k, sy = y * k, on = (bits[sy * row + (sx >> 3)] >> (7 - (sx & 7))) & 1, p = (y * w + x) * 4; img.data[p] = img.data[p + 1] = img.data[p + 2] = on ? 255 : 0; img.data[p + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const Z = window.ZXing, hints = new Map(); hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128]); hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const r = new Z.MultiFormatReader(); r.setHints(hints);
    try { return r.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText(); } catch (e) { return ''; }
  }, { W: pg.W, H: pg.H, bits: Array.from(pg.bits), k });
  await pp.goto(base + '#orders'); await pp.waitForSelector('#woTabs'); await pp.click('[data-wo-tab="new"]'); await pp.waitForFunction(() => !!window.ZXing);
  await pp.fill('#woSize', '210x120'); await pp.selectOption('#woCol', 'Black'); await pp.fill('#woQty', '3'); await pp.click('#woMakeB');
  await pp.waitForSelector('#pdfAsk');
  expect('phone: work order labels offer a PDF at the exact size (Small 50 x 25 mm), no size question', !(await pp.$('#lblAsk')) && /3 labels · Small 50 × 25 mm/.test(await pp.textContent('#pdfAsk h3')));
  let pdf = await pdfOf('[data-pdf="pdf"]'), pg = pages(pdf.buf);
  expect('the PDF has 3 pages of 50.3 x 25.1 mm, one label each (' + pdf.name + ')', pg.length === 3 && pg.every((x) => Math.abs(x.w - 142.58) < 0.1 && Math.abs(x.h - 71.15) < 0.1 && x.bits && x.bits.length === Math.ceil(x.W / 8) * x.H) && /\.pdf$/.test(pdf.name));
  const wid = (await pp.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('armorx-inv-v1')).wo.orders).filter((k) => /^WOMQD/.test(k)).sort().pop()));
  const codes = []; for (const x of pg) codes.push(await decode(x, 2));
  expect('each PDF label scans at 203 dpi as its own net (' + codes.join(', ') + ')', codes.length === 3 && codes.every((c, i) => c === wid + '-0' + (i + 1) + '/3'));
  expect('pure black and white, with black on the label', pg.every((x) => { let blk = 0; for (const b of x.bits) blk += 8 - b.toString(2).split('1').length + 1; return blk > 2000; }));
  expect('the order counts as printed (no print dialog opened)', (await pp.evaluate(() => window.__printed)) === 0 && !(await pp.$('.wo-wait')));
  // custom labels: Small, the customer order number + net number scans
  await pp.click('[data-wo-open="C6128"]'); await pp.click('#woPrAll'); await pp.click('#kindAsk [data-pk="both"]'); await pp.waitForSelector('#pdfAsk');
  pdf = await pdfOf('[data-pdf="pdf"]'); pg = pages(pdf.buf);
  const cc = []; for (const x of pg) cc.push(await decode(x, 2));
  expect('custom labels as PDF: Small pages, each barcode scans (' + cc.join(', ') + ')', pg.length >= 1 && pg.every((x) => Math.abs(x.w - 142.58) < 0.1) && cc.every((c) => /^\d+$/.test(c)));
  // window work order labels (WOMQW, v27) as PDF: Small pages, each barcode scans at 203 dpi
  await pp.goto(base + '#orders'); await pp.waitForSelector('#woTabs'); await pp.click('[data-wo-tab="new"]'); await pp.click('[data-wo-type="Window"]'); await pp.waitForSelector('[data-wo-type="Window"].primary');
  await pp.fill('#woSize', '90x120'); await pp.selectOption('#woCol', 'Cream'); await pp.fill('#woQty', '2'); await pp.click('#woMakeB'); await pp.waitForSelector('#pdfAsk');
  pdf = await pdfOf('[data-pdf="pdf"]'); pg = pages(pdf.buf);
  const wpc = []; for (const x of pg) wpc.push(await decode(x, 2));
  expect('window work order labels as PDF: 2 Small pages, each scans as its net (' + wpc.join(', ') + ')', pg.length === 2 && pg.every((x) => Math.abs(x.w - 142.58) < 0.1 && Math.abs(x.h - 71.15) < 0.1) && wpc[0] === 'WOMQW001-01/2' && wpc[1] === 'WOMQW001-02/2');
  // shelf labels on the Large roll: 4 x 6 in landscape pages
  await pp.goto(base + '#print'); await pp.waitForSelector('#pL');
  await pp.click('#pL'); await pp.click('[data-lsz="L"]'); await pp.waitForSelector('#pdfAsk');
  pdf = await pdfOf('[data-pdf="pdf"]'); pg = pages(pdf.buf);
  const lc = await decode(pg[0], 1.5);
  expect('Large shelf labels as PDF: 30 pages of 152.4 x 101.6 mm (landscape), the first scans as ' + lc, pg.length === 30 && pg.every((x) => x.w === 432 && x.h === 288) && /^A[LR]-C\d-R\d$/.test(lc));
  await pp.click('#pL'); await pp.click('[data-lsz="S"]'); await pp.waitForSelector('#pdfAsk');
  await pp.click('[data-pdf="print"]'); await pp.waitForFunction(() => window.__printed === 1);
  expect('phone: Print from this page still opens the print screen', (await pp.evaluate(() => window.__printed)) === 1 && !(await pp.$('#pdfAsk')));
  await pp.click('#pH'); await pp.waitForFunction(() => window.__printed === 2);
  expect('A4 lists print straight, no PDF question', !(await pp.$('#pdfAsk')) && (await pp.evaluate(() => window.__printed)) === 2);
  await phone.close(); srv.close();

  // ---- laptops (owner 6 Dec 2026): managers on a small laptop never scroll sideways or hunt for the main button ----
  for (const [LW, LH] of [[1280, 720], [1366, 768], [1920, 1080]]) {
    const lp = await browser.newPage({ viewport: { width: LW, height: LH } });
    lp.on('pageerror', (e) => errors.push(e.message));
    await lp.route(/google|googleapis|gstatic/, (r) => r.abort());
    const ls = JSON.parse(JSON.stringify(STATE)); ls.batches = {}; ls.auth = { t: 'x', exp: Date.now() + 864e5, id: 'EMP-00', name: 'Owner', level: 'Owner' };
    ls.stock = {}; ['DN-185x80-BK', 'DN-200x100-BR', 'DN-210x100-GR'].forEach((id, i) => { ls.stock[id] = i; });
    await lp.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(ls));
    await lp.goto('file://' + path.join(__dirname, '..', 'index.html') + '#orders'); await lp.waitForSelector('#woNew');
    for (const [l, pur] of [['210x100 Black 25\n210x105 Grey 16\n220x120 Brown 10', 'FBA'], ['205x90 Brown 12', 'Rack'], ['240x150 Grey 3\n215x95 Black 5', 'Bulk']]) {
      if (!(await lp.isVisible('#woNew'))) await lp.click('[data-wo-tab="new"]');
      await lp.click('.wo-paste summary'); await lp.fill('#woPaste', l); await lp.click('#woCheck'); await lp.selectOption('#woPur', pur);
      if (pur !== 'Rack') await lp.fill('#woRef', 'FBA15LONGSHIPMENTID');
      await lp.fill('#woNote', 'A long comment for the whole order so the column has to wrap'); await lp.click('#woMakeB');
      await lp.waitForSelector('#woDetail:not([hidden])'); // made: the list shows with the new order open
    }
    await lp.waitForTimeout(300); // the last order's print step has saved
    await Promise.all([lp.waitForEvent('load'), lp.evaluate(() => { const s = JSON.parse(localStorage.getItem('armorx-inv-v1')); Object.values(s.wo.orders.WOMQD001.nets).forEach((n, k) => { if (n) { n.step = k % 6; n.st = k % 2 ? 'recv' : 'wait'; } }); localStorage.setItem('armorx-inv-v1', JSON.stringify(s)); location.hash = 'dashboard'; location.reload(); })]); // wait for the reload, not the old page
    await lp.waitForSelector('#app h2');
    const fit = () => lp.evaluate(() => ({ doc: document.documentElement.scrollWidth, top: document.querySelector('header.top').offsetHeight,
      wide: [...document.querySelectorAll('#app *')].filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 4 && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && getComputedStyle(e).overflowX !== 'visible').map((e) => (e.id || e.className || e.tagName) + ' ' + e.clientWidth + '/' + e.scrollWidth) }));
    const bad = [];
    for (const pg of ['dashboard', 'scan', 'pick', 'orders', 'production', 'stock', 'racks', 'refill', 'help', 'feedback', 'print', 'log', 'usage', 'people', 'settings', 'amazon']) {
      await lp.evaluate((h) => { location.hash = h; }, pg); await lp.waitForTimeout(150);
      const m = await fit();
      if (m.doc > LW || m.wide.length || m.top > 70) bad.push(pg + ' (page ' + m.doc + ' px, top bar ' + m.top + ' px' + (m.wide.length ? ', ' + m.wide.join(', ') : '') + ')');
    }
    expect(LW + 'x' + LH + ': every manager page fits the screen: no sideways scrolling, top bar in one row' + (bad.length ? ': ' + bad.join('; ') : ''), !bad.length);
    await lp.evaluate(() => { location.hash = 'orders'; }); await lp.waitForTimeout(300);
    await lp.waitForSelector('.wo-tw');
    const ord = await lp.evaluate((W) => ({ list: Math.round(document.querySelector('.wo-tw').getBoundingClientRect().top), act: [...document.querySelectorAll('[data-wo-print]')].every((b) => b.getBoundingClientRect().right <= W * 0.6) }), LW); // owner 20 Dec 2026: Open and Print labels right after the order number, never far right
    expect(LW + ': Work orders opens on the Orders list (on the first screen) and every Print labels button is on screen', (await lp.isVisible('.wo-tw')) && ord.list < LH && ord.act && (await lp.$$('[data-wo-print]')).length === 3);
    await lp.click('.wo-idl[data-wo-open="WOMQD001"]'); await lp.waitForTimeout(700);
    const det = await lp.evaluate(() => { const b = document.getElementById('woPrAll').getBoundingClientRect(), t = document.querySelector('header.top').offsetHeight; return { top: b.top, bottom: b.bottom, t }; });
    expect(LW + ': an opened order shows Print all labels below the top bar, and folds its 51 nets', det.top >= det.t && det.bottom <= LH && !!(await lp.$('#woAll')) && !(await lp.$('.wo-nets')));
    await lp.mouse.wheel(0, 700); await lp.waitForTimeout(300);
    const det2 = await lp.evaluate(() => { const b = document.getElementById('woPrAll').getBoundingClientRect(); return b.top >= document.querySelector('header.top').offsetHeight - 1 && b.bottom <= innerHeight; });
    expect(LW + ': scrolling down the order, its buttons stay on screen', det2);
    await lp.evaluate(() => { location.hash = 'pick'; }); await lp.waitForSelector('#pIn');
    await lp.fill('#pIn', 'MQDR-210x100-BK\t2\n200x100 Brown 1\n185x80 Black 40\nMQD-220x120-BRW 2\n230x140 Grey 3'); await lp.click('#pGo'); await lp.waitForSelector('#pFin');
    const fin = await lp.evaluate(() => { const b = document.getElementById('pFin').getBoundingClientRect(); return b.bottom <= innerHeight && b.top >= 0; });
    expect(LW + ': pick list with short lines: Final is on screen without scrolling', fin && (await lp.evaluate(() => document.documentElement.scrollHeight)) > LH);
    await lp.click('#tMore'); await lp.waitForSelector('#tMoreP:not([hidden])');
    expect(LW + ': More opens the other pages and Sign out', /Scan log[\s\S]*Settings[\s\S]*Sign out/.test(await lp.textContent('#tMoreP')));
    await lp.close();
  }

  // ---- window and exhaust racks (owner 19 Dec 2026, phase 1): IN/OUT by size either way round, door or window, top only,
  //      Returns boxes, rack map type + zoom, print choice, Check a box, Help, feedback, phone cards ----
  const pw = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  pw.on('pageerror', (e) => errors.push(e.message));
  await pw.route(/google|googleapis|gstatic/, (r) => r.abort());
  const wst = JSON.parse(JSON.stringify(STATE)); wst.stock = {}; wst.shelf = {}; wst.batches = {}; wst.layout = 'v8';
  await pw.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(wst));
  await pw.goto('file://' + path.join(__dirname, '..', 'index.html') + '#scan'); await pw.waitForSelector('#scanIn');
  const SW = () => pw.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  const wscan = async (c) => { await pw.fill('#scanIn', c); await pw.press('#scanIn', 'Enter'); await pw.waitForTimeout(120); };
  const wsize = async (v) => { await pw.fill('#paSize', v); await pw.waitForTimeout(120); return pw.$$eval('[data-pa-size]', (a) => a.map((x) => x.textContent.replace(/\s+/g, ' ').trim())); };
  await wscan('CMD-PUTAWAY');
  let hw = await wsize('120 90');
  expect('windows: 120 90 finds the window 90x120 (small number first)', hw.length >= 1 && /90 × 120 · Window/.test(hw[0]));
  await pw.click('[data-pa-size="90x120"]');
  expect('windows: colours Black, Grey, Cream, White', (await pw.$$eval('.pa-col', (a) => a.map((x) => x.textContent.trim().split(' ')[0]))).join() === 'Black,Grey,Cream,White');
  await pw.click('.pa-col >> nth=0');
  expect('windows: the box is IR-C1-R3, the Black row', /IR-C1-R3/.test(await pw.textContent('.pa-loc')) && /Black row/i.test(await pw.textContent('.pa-hint')));
  await pw.click('[data-pa-add="10"]'); await pw.waitForTimeout(200);
  let sw = await SW();
  expect('windows: IN +10 puts 10 in the box and in stock (no box size)', sw.stock['WN-90x120-BK'] === 10 && sw.shelf['IR-C1-R3|WN-90x120-BK'].qty === 10);
  for (const q of ['18', '22']) { await wsize('90 120'); await pw.click('[data-pa-size="90x120"]'); await pw.click('.pa-col >> nth=0'); await pw.fill('#paTopQty', q); await pw.click('[data-pa-topother]'); await pw.waitForTimeout(200); }
  sw = await SW();
  expect('windows: boxes on top are kept one by one (18, 22), no full box size', sw.stock['WN-90x120-BK'] === 50 && JSON.stringify(sw.shelf['TOP|WN-90x120-BK'].parts) === '[18,22]');
  hw = await wsize('80 190');
  expect('windows: 80 190 is a door size and a window size: the app asks which', hw.some((x) => /190 × 80 · Door/.test(x)) && hw.some((x) => /80 × 190 · Window/.test(x)) && /Door or window/.test(await pw.textContent('#app')));
  await pw.click('[data-pa-size="80x190"]'); await pw.click('.pa-col >> nth=1'); await pw.fill('#paTopQty', '7'); await pw.click('[data-pa-topother]'); await pw.waitForTimeout(200);
  sw = await SW();
  expect('windows: a size with no rack box is kept only on top (7 Grey 80x190)', sw.stock['WN-80x190-GR'] === 7 && sw.shelf['TOP|WN-80x190-GR'].qty === 7);
  expect('windows: feet sizes: 3 4 finds 3x4 ft', (await wsize('3 4')).some((x) => /3 × 4 ft/.test(x)));
  await wsize('20 20'); await pw.click('[data-pa-size="20x20"]');
  expect('exhaust: 20x20 has Yellow, kept on top', /Yellow \(top\)/.test(await pw.textContent('#app')));
  await pw.click('[data-pa-back]');
  await wscan('OF-C1-R5');
  expect('a Returns box label (R5) says it stays empty', /Returns box/.test(await pw.textContent('#fb')));
  await wscan('CMD-TAKEOUT'); await wsize('90 120'); await pw.click('[data-pa-size="90x120"]'); await pw.click('.pa-col >> nth=0');
  await pw.click('[data-pa-toppart="22"]'); await pw.waitForTimeout(200);
  sw = await SW();
  expect('windows: OUT of the whole box of 22 from the top', sw.stock['WN-90x120-BK'] === 28 && JSON.stringify(sw.shelf['TOP|WN-90x120-BK'].parts) === '[18]');
  expect('windows: IN and OUT fit the phone', (await pw.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await pw.evaluate(() => { location.hash = 'stock'; }); await pw.waitForSelector('#sType');
  await pw.selectOption('#sType', 'Window'); await pw.waitForTimeout(200);
  expect('Stock: Windows shows window nets as cards on the phone, no sideways scrolling', /Cream/.test(await pw.textContent('#app')) && !/185x80/.test(await pw.textContent('#app')) && (await pw.$('table.tcards')) && (await pw.evaluate(() => [...document.querySelectorAll('#app *')].every((e) => e.scrollWidth <= e.clientWidth + 4 || getComputedStyle(e).overflowX === 'visible'))));
  await pw.evaluate(() => { location.hash = 'help'; }); await pw.waitForSelector('#hq');
  await pw.fill('#hq', 'IR-C1-R3'); await pw.waitForTimeout(250);
  expect('Help: a window box code answers from the live data', /90x120 Black/.test(await pw.textContent('#hOut')));
  await pw.fill('#hq', 'returns'); await pw.waitForTimeout(250);
  expect('Help: Returns has an answer', /Returns/.test(await pw.textContent('#hOut')));
  await pw.evaluate(() => { location.hash = 'feedback'; }); await pw.waitForSelector('#fbText');
  await pw.click('[data-k="Problem"]'); await pw.fill('#fbText', 'Size buttons too small'); await pw.click('#fbSend'); await pw.waitForTimeout(200);
  sw = await SW();
  expect('Feedback: sent from the phone and listed with status New', (sw.fbLocal || []).some((x) => x.kind === 'Problem' && x.text === 'Size buttons too small') && /Size buttons too small[\s\S]*/.test(await pw.textContent('.fb-list')));
  await pw.selectOption('.fb-st', 'Planned'); await pw.waitForTimeout(150);
  expect('Feedback: a manager sets the status', (await SW()).fbLocal[0].status === 'Planned');
  // phase 2 (v27): window and exhaust nets on the pick list, in walking order: inside room first, then outside A to N
  await pw.evaluate(() => { location.hash = 'pick'; }); await pw.waitForSelector('#pIn');
  await pw.fill('#pIn', 'MQ-120x90-BK 12\n20x20 Black 1\n80x190 Grey 2\nMQW-60x90-BK 1\n210x90 Black 1\n200x100 BK 1'); await pw.click('#pGo'); await pw.waitForSelector('#pFin');
  const prow = await pw.$$eval('#pOut .sheet tbody tr', (a) => a.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  const iw = (re) => prow.findIndex((x) => re.test(x));
  expect('pick list: Inside room first (20x20 exhaust in OF), then Outside racks: doors, then windows; a top-only size says Top above (' + prow.length + ' rows)',
    /Inside room/.test(prow[0]) && /OF-C1-R3/.test(prow[1]) && /20x20 Black/.test(prow[1]) && /Outside racks/.test(prow[2]) && iw(/210x90 Black/) > 2 && iw(/210x90 Black/) < iw(/90x120 Black/) && /Top above/.test(prow[iw(/80x190 Grey/)]));
  expect('pick list: 12 of 90x120 Black = 10 from the box + 2 from the top box; 80x190 from the top above its side', /Pick 10 from the box \+ 2 from the top box/.test(prow[iw(/90x120 Black/)]) && /From the top above/.test(prow[iw(/80x190 Grey/)]));
  expect('pick list: a door size written door-way (200x100 BK) is never read as a window', !prow.some((x) => /100x200/.test(x)));
  expect('pick list: a custom MQW SKU is refused with a reason', /MQW-60x90-BK 1 \(custom size/.test(await pw.textContent('#pOut')));
  expect('pick list with windows fits the phone', (await pw.evaluate(() => document.documentElement.scrollWidth)) <= 390);
  await pw.click('[data-pchoice="WN-20x20-BK|drop"]'); await pw.click('[data-pchoice="DN-210x90-BK|drop"]'); await pw.click('#pFin'); await pw.click('#pYes'); await pw.waitForTimeout(200);
  sw = await SW();
  expect('pick list Final: window nets come off stock, the box first, then the top', sw.stock['WN-90x120-BK'] === 16 && sw.shelf['IR-C1-R3|WN-90x120-BK'].qty === 0 && sw.stock['WN-80x190-GR'] === 5 && Object.values(sw.picks).some((pk) => pk.lines['WN-90x120-BK'] && pk.lines['WN-90x120-BK'].qty === 12));
  await pw.close();

  const pl = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  pl.on('pageerror', (e) => errors.push(e.message));
  await pl.route(/google|googleapis|gstatic/, (r) => r.abort());
  await pl.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(wst));
  await pl.goto('file://' + path.join(__dirname, '..', 'index.html') + '#racks'); await pl.waitForSelector('#rType');
  const rk = async () => pl.evaluate(() => ({ w: document.documentElement.scrollWidth, n: document.querySelectorAll('#app .bx').length }));
  const nb = {};
  for (const t of ['Door', 'Window', 'Exhaust', 'All']) { await pl.selectOption('#rType', t); await pl.waitForTimeout(250); nb[t] = await rk(); }
  // owner 23 Dec 2026: sizes show the way the Amazon SKU writes them (MQ-3x2.5-BK = 3x2.5 ft, MQ-30x25-BK = 30x25, MQ-90x120-BK = 90x120)
  await pl.selectOption('#rType', 'Window'); await pl.waitForTimeout(250);
  const gl = await pl.evaluate(() => [document.querySelector('[data-b="GL-C2-R3"]').textContent, document.querySelector('#side-FL').textContent, document.querySelector('[data-b="IR-C1-R3"]').textContent]);
  await pl.selectOption('#rType', 'Exhaust'); await pl.waitForTimeout(250);
  const of3 = await pl.evaluate(() => document.querySelector('[data-b="OF-C3-R3"]').textContent);
  expect('Rack map: sizes as the Amazon SKU writes them: GL-C2 3x2.5 ft, side FL ends at 6x2 ft, OF-C3 30x25; 90x120 stays as it is', /^3x2\.5 ft/.test(gl[0]) && /6x2 ft/.test(gl[1]) && !/2x6 ft/.test(gl[1]) && /^90x120/.test(gl[2]) && /^30x25/.test(of3), JSON.stringify(gl) + ' ' + of3);
  await pl.selectOption('#rType', 'Window'); await pl.waitForTimeout(200); await pl.fill('#rq', '2.5 3'); await pl.waitForTimeout(250);
  expect('Rack map: typing 2.5 3 (or 3 2.5) still finds 3x2.5 ft', !!(await pl.$('.bx.hl[data-b="GL-C2-R3"]')));
  await pl.fill('#rq', '3 2.5'); await pl.waitForTimeout(250);
  expect('Rack map: ... the other way round too', !!(await pl.$('.bx.hl[data-b="GL-C2-R3"]')));
  await pl.fill('#rq', '');
  expect('Rack map: Doors 240 boxes, Windows and Exhaust their own, All = every box; nothing scrolls sideways', nb.Door.n === 240 && nb.Window.n > 400 && nb.Exhaust.n >= 180 && nb.All.n === nb.Door.n + nb.Window.n + nb.Exhaust.n && Object.values(nb).every((x) => x.w <= 1280));
  await pl.selectOption('#rType', 'All'); await pl.click('[data-z="-1"]'); await pl.click('[data-z="-1"]'); await pl.waitForTimeout(200);
  expect('Rack map: zoom out to the floor plan, one tile per side (8 door + 20 window + 6 inside)', (await pl.$$('.fp-t')).length === 34);
  await pl.click('.fp-t[data-side="IR"]'); await pl.waitForTimeout(250);
  expect('Rack map: a floor plan tile opens that side', /IR/.test(await pl.textContent('#app')) && (await pl.$$('.fp-t')).length === 0);
  await pl.fill('#rq', '120 90'); await pl.waitForTimeout(250);
  expect('Rack map: find 120 90 marks the window boxes', (await pl.$$('.bx.hl')).length >= 4);
  await pl.evaluate(() => { location.hash = 'print'; }); await pl.waitForSelector('[data-pt]');
  await pl.click('[data-pt="Win"]'); await pl.waitForTimeout(250);
  const wsides = await pl.$$eval('#pSide option', (a) => a.map((o) => o.value || o.textContent));
  expect('Setup labels: Windows and exhaust lists only window and inside sides', wsides[0] === 'OF' && wsides.includes('NL') && !wsides.includes('AR') && /All 26 sides/.test(wsides[wsides.length - 1]));
  await pl.selectOption('#pSide', 'ER'); await pl.waitForTimeout(250);
  expect('Setup labels: a window side gets its RETURNS labels and a TOP label', /RETURNS/.test(await pl.textContent('#cntL, #prevL')) || /RETURNS/.test(await pl.evaluate(() => document.getElementById('prevL').textContent + document.getElementById('cntL').textContent)));
  expect('Setup labels page fits the laptop', (await pl.evaluate(() => document.documentElement.scrollWidth)) <= 1280);
  // phase 3 (v27): window work orders WOMQW: one type per order, Small label with the velcro roll, Cutting / Stitching / Packing, Rack-in
  await pl.evaluate(() => { location.hash = 'orders'; }); await pl.waitForSelector('#woTabs');
  await pl.click('[data-wo-tab="new"]'); await pl.click('[data-wo-type="Window"]'); await pl.waitForSelector('[data-wo-type="Window"].primary');
  expect('New work order: Window and exhaust nets offers the window colours', (await pl.$$eval('#woCol option', (a) => a.map((o) => o.textContent))).join() === 'Black,Grey,Cream,White,Yellow');
  await pl.fill('#woSize', '120x90'); await pl.selectOption('#woCol', 'Black'); await pl.fill('#woQty', '2'); await pl.click('#woAdd');
  await pl.click('.wo-paste summary'); await pl.fill('#woPaste', '3x4 ft White 1\n210x150 Brown 5'); await pl.click('#woCheck');
  expect('a door line is left out of a window order', /cannot be read/.test(await pl.textContent('#woPrev')) && /210x150 Brown 5/.test(await pl.inputValue('#woPaste')));
  await pl.click('#woMakeB'); await pl.waitForTimeout(400);
  const wwl = await pl.$$eval('#print-area .lbl-wo', (l) => l.map((e) => { const b = e.getBoundingClientRect(); return { t: e.textContent, bars: !!e.querySelector('svg.bc rect, svg.bc path'),
    fits: e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1 && [...e.querySelectorAll('*')].every((c) => { const r = c.getBoundingClientRect(); return !r.width || (r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5); }) }; }));
  expect('WOMQW001: 3 Small labels: WINDOW NET, velcro roll in mm, size small number first, colour, code; nothing cut', wwl.length === 3 && /WINDOW NET/.test(wwl[0].t) && /4330/.test(wwl[0].t) && /90x120/.test(wwl[0].t) && /BLACK/.test(wwl[0].t) && /WOMQW001-01\/3/.test(wwl[0].t) && /3x4 ft/.test(wwl[2].t) && /WHITE/.test(wwl[2].t) && /4397/.test(wwl[2].t) && wwl.every((x) => x.fits && x.bars) && (await pl.getAttribute('#print-area', 'class')) === 'lbl-S');
  await pl.evaluate(() => { location.hash = 'scan'; }); await pl.waitForSelector('#scanIn');
  const scl = async (c) => { await pl.fill('#scanIn', c); await pl.press('#scanIn', 'Enter'); await pl.waitForTimeout(80); };
  const btl = async () => ((await pl.$('[data-wo]')) ? pl.textContent('[data-wo]') : ''), wseq = [];
  for (let i = 0; i < 6; i++) { await scl('WOMQW001-01/3'); wseq.push(await btl()); await pl.click('[data-wo]'); }
  expect('a window work order net: Cutting, Stitching, Packing, each Received then Done (' + wseq.join(', ') + ')', wseq.join('|') === 'Cutting: received|Cutting: done|Stitching: received|Stitching: done|Packing: received|Packing: done');
  await scl('WOMQW001-01/3');
  expect('Rack-in shows its window box IR-C1-R3', /IR-C1-R3/.test(await pl.textContent('.pa-loc')));
  await scl('IR-C1-R3'); await pl.waitForTimeout(150);
  const slw = await pl.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  expect('Rack-in adds the window net to stock and to its box', slw.stock['WN-90x120-BK'] === 1 && slw.shelf['IR-C1-R3|WN-90x120-BK'].qty === 1 && slw.wo.orders.WOMQW001.nets[1].st === 'racked');
  await pl.close();

  // ---- New look (owner 20 Dec 2026): one switch per person in Help; same data, Amazon-style steps, fewer taps ----
  const pn = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  pn.on('pageerror', (e) => errors.push(e.message));
  await pn.route(/google|googleapis|gstatic/, (r) => r.abort());
  const nst = JSON.parse(JSON.stringify(STATE)); nst.batches = {}; nst.stock = { 'DN-185x80-BK': 1, 'DN-185x85-BR': 0, 'DN-190x80-GR': 2 };
  await pn.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(nst));
  await pn.goto('file://' + path.join(__dirname, '..', 'index.html') + '#help'); await pn.waitForSelector('#nlTg');
  const NS = () => pn.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  const nlOn = () => pn.evaluate(() => document.body.classList.contains('nl'));
  expect('New look: off at first, the switch sits in Help', !(await nlOn()) && !(await pn.isChecked('#nlTg')));
  await pn.click('.nl-tg'); await pn.waitForTimeout(150);
  expect('New look: one tap turns it on for this person', (await nlOn()) && (await NS()).settings.newLook['EMP-06'] === true);
  await pn.evaluate(() => { location.hash = 'scan'; }); await pn.waitForSelector('#scanIn');
  await pn.click('[data-act="PUTAWAY"]'); await pn.waitForSelector('.nl-steps');
  const nowStep = () => pn.textContent('.nl-steps li.now .nl-lab');
  expect('New look IN: step 1 Size; the camera button and Check a box step aside', (await nowStep()) === 'Size' && !(await pn.isVisible('#camBtn')) && !(await pn.isVisible('.chk-w')) && (await pn.isVisible('.nl-cam')));
  await pn.fill('#paSize', '185 90'); await pn.waitForTimeout(120); await pn.click('[data-pa-size="185x90"]');
  expect('New look IN: step 2 Colour, step 1 ticked', (await nowStep()) === 'Colour' && (await pn.textContent('.nl-steps li.done .nl-num')) === '✓');
  await pn.click('[data-pa-net="DN-185x90-BK"]');
  expect('New look IN: step 3 How many, with the box in big letters', (await nowStep()) === 'How many' && /AR-C4-R3/.test(await pn.textContent('.pa-loc')));
  await pn.click('[data-pa-add="2"]'); await pn.waitForTimeout(150);
  expect('New look IN saves the same as the old look: stock and the box go up by 2', (await NS()).stock['DN-185x90-BK'] === 2 && (await NS()).shelf['AR-C4-R3|DN-185x90-BK'].qty === 2);
  if (await pn.$('[data-pa-back]')) await pn.click('[data-pa-back]'); await pn.waitForSelector('.nl-recent');
  expect('New look IN: "Your last sizes" offers 185 x 90', !!(await pn.$('.nl-recent [data-pa-size="185x90"]')));
  await pn.click('[data-act="PUTAWAY"]'); await pn.waitForTimeout(100);
  await pn.evaluate(() => { location.hash = 'pick'; }); await pn.waitForSelector('#pIn');
  await pn.fill('#pIn', '185x80 Black 3\n185x85 Brown 2\n190x80 Grey 4'); await pn.click('#pGo'); await pn.waitForSelector('.nl-bulk');
  expect('New look pick list: one choice for all 3 short lines, each line folded', (await pn.$$('[data-pbulk]')).length >= 3 && (await pn.$$('.pls-more')).length === 3);
  await pn.click('[data-pbulk="drop"]'); await pn.waitForTimeout(100);
  expect('New look pick list: Remove all marks every short line Removed', (await pn.$$eval('.pls .pill', (a) => a.map((x) => x.textContent))).every((t) => t === 'Removed'));
  await pn.click('[data-pbulk="keep"]'); await pn.click('#pFin'); await pn.waitForTimeout(100);
  expect('New look pick list: after Keep all, Final asks Yes / No straight away', !!(await pn.$('#pYes')));
  await pn.click('#pNo');
  await pn.evaluate(() => { location.hash = 'dashboard'; }); await pn.waitForSelector('.nl-low');
  expect('New look Dashboard: Needs attention is one line per net, no Make 20 button per net', (await pn.$$('.nl-low')).length >= 3 && !(await pn.$('[data-make]')));
  const lowIds = await pn.$$eval('[data-lowtick]', (a) => a.slice(0, 2).map((x) => x.dataset.lowtick));
  for (const id of lowIds) await pn.check('[data-lowtick="' + id + '"]');
  const lowBtn = /Make 1 work order: (\d+) nets \(2 kinds\)/.exec(await pn.textContent('#lowMake')), lowQ = lowBtn ? +lowBtn[1] : -1;
  expect('New look Dashboard: the button counts the ticked nets (' + lowQ + ')', lowIds.length === 2 && lowQ >= 40);
  await pn.click('#lowMake'); await pn.waitForSelector('#woMakeB');
  const wtxt = await pn.textContent('#app'), lsz = lowIds.map((id) => id.split('-')[1]);
  expect('New look Dashboard: Make 1 work order fills the New work order with both nets', wtxt.includes(lsz[0]) && wtxt.includes(lsz[1]) && (await pn.evaluate(() => location.hash)) === '#orders');
  await pn.click('#woMakeB'); await pn.waitForTimeout(500); if (await pn.$('[data-pdf="print"]')) { await pn.click('[data-pdf="print"]'); await pn.waitForTimeout(200); }
  const nwo = Object.values((await NS()).wo.orders);
  expect('New look: it is ONE work order with both nets', nwo.length === 1 && Object.keys(nwo[0].nets).length === lowQ);
  await pn.evaluate(() => { location.hash = 'dashboard'; }); await pn.waitForTimeout(150); await pn.evaluate(() => { location.hash = 'orders'; }); await pn.waitForSelector('.wo-tw');
  expect('New look Work orders: Delete ticked and Clear all sit under "Delete orders"', !!(await pn.$('.wo-delm summary')) && !(await pn.isVisible('#woDelAll')));
  await pn.click('.wo-idl'); await pn.waitForTimeout(300);
  expect('New look: an opened order shows its step ladder', new RegExp(lowQ + '\\s*Cutting').test(await pn.textContent('.nl-ladder')));
  await pn.evaluate(() => { location.hash = 'feedback'; }); await pn.waitForSelector('#fbLook');
  await pn.click('#fbLookS');
  expect('Feedback: Old or new asks for a choice first', /Tap Old look or New look/.test(await pn.textContent('#fbLookM')));
  await pn.click('[data-lk="New"]'); await pn.fill('#fbLookT', 'quicker'); await pn.click('#fbLookS'); await pn.waitForTimeout(100);
  const fbl = (await NS()).fbLocal.slice(-1)[0];
  expect('Feedback: "Old look or new look?" is saved as feedback on the page look', fbl.page === 'look' && fbl.text === 'New look (using the new look): quicker');
  expect('How it is used: the look is counted', ((await NS()).use.c['look:new'] || 0) >= 1);
  await pn.evaluate(() => { location.hash = 'stock'; }); await pn.waitForTimeout(200); await pn.evaluate(() => window.scrollTo(0, 1500)); await pn.waitForTimeout(100);
  await pn.evaluate(() => { location.hash = 'racks'; }); await pn.waitForTimeout(200);
  expect('Every look: a new page opens at the top', (await pn.evaluate(() => window.scrollY)) === 0);
  for (const [LW, LH] of [[1280, 720], [390, 844]]) {
    await pn.setViewportSize({ width: LW, height: LH }); const wide = [];
    for (const pg of ['dashboard', 'scan', 'pick', 'orders', 'stock', 'help', 'feedback', 'usage']) { await pn.evaluate((h) => { location.hash = h; }, pg); await pn.waitForTimeout(120); if ((await pn.evaluate(() => document.documentElement.scrollWidth)) > LW) wide.push(pg); }
    expect(LW + ' px: new look pages never scroll sideways' + (wide.length ? ': ' + wide.join(', ') : ''), !wide.length);
  }
  await pn.evaluate(() => { location.hash = 'help'; }); await pn.waitForSelector('#nlTg'); await pn.click('.nl-tg'); await pn.waitForTimeout(100);
  await pn.evaluate(() => { location.hash = 'scan'; }); await pn.waitForSelector('#scanIn'); await pn.click('[data-act="PUTAWAY"]'); await pn.waitForTimeout(100);
  expect('New look off again: back to the old screens', !(await nlOn()) && !(await pn.$('.nl-steps')) && (await pn.isVisible('#camBtn')));
  await pn.close();

  // ---- New look batch D + Dashboard relook (owner 20 Dec 2026); old batches (WO-0001) gone from every screen ----
  const pd = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  pd.on('pageerror', (e) => errors.push(e.message));
  await pd.route(/google|googleapis|gstatic/, (r) => r.abort());
  const dst = JSON.parse(JSON.stringify(STATE)); dst.stock = { 'DN-185x80-BK': 3, 'DN-190x80-GR': 2 }; dst.settings.newLook = { 'EMP-06': true };
  dst.shelf = { 'AR-C1-R1|DN-185x80-BK': { box: 'AR-C1-R1', net: 'DN-185x80-BK', qty: 3 } };
  await pd.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('armorx-inv-v1', s); sessionStorage.setItem('seeded', '1'); } window.print = () => {}; }, JSON.stringify(dst));
  await pd.goto('file://' + path.join(__dirname, '..', 'index.html') + '#batches'); await pd.waitForTimeout(300);
  const DS = () => pd.evaluate(() => JSON.parse(localStorage.getItem('armorx-inv-v1')));
  expect('Old batches page is gone: #batches opens another page', !/Batches &|Create a production batch/.test(await pd.textContent('#app')));
  await pd.evaluate(() => { location.hash = 'pick'; }); await pd.waitForSelector('#pIn');
  await pd.fill('#pIn', '185x80 Black 3\n190x80 Grey 2'); await pd.click('#pGo'); await pd.waitForTimeout(150);
  if (await pd.$('[data-pbulk="keep"]')) await pd.click('[data-pbulk="keep"]');
  await pd.click('#pFin'); await pd.waitForTimeout(100); await pd.click('#pKeep'); await pd.waitForTimeout(200);
  await pd.evaluate(() => { location.hash = 'dashboard'; }); await pd.waitForSelector('.nl-end');
  const ddtx = await pd.textContent('#app');
  expect('New look Dashboard: 4 numbers, "Before the day ends" lists the open pick list, the rest folded', (await pd.$$('.nl-kpis .kpi')).length === 4 && /1\s*open pick list/.test(await pd.textContent('.nl-end')) && !(await pd.$eval('.nl-more', (d) => d.open)));
  expect('Dashboard: no old batch labels board (WO-0001)', !/Older batch labels|WO-0001/.test(ddtx));
  await pd.evaluate(() => { location.hash = 'scan'; }); await pd.waitForSelector('.nl-jobs');
  expect('New look worker home: "Your jobs" shows 5 nets to pick', /5\s*nets to pick/.test(await pd.textContent('.nl-jobs')));
  await pd.click('[data-job="pick"]'); await pd.waitForSelector('.nl-next');
  expect('Picker view: next box in walking order, AR-C1-R1, pick 3', (await pd.textContent('.nl-nbox')) === 'AR-C1-R1' && /pick 3/.test(await pd.textContent('.nl-nnet')));
  await pd.click('[data-pa-skip]'); await pd.waitForTimeout(100);
  expect('Picker view: Skip shows the other net', /190 × 80 Grey/.test(await pd.textContent('.nl-nnet')));
  await pd.click('[data-pa-skip]'); await pd.waitForTimeout(100); // all skipped: starts again at the first
  await pd.click('[data-pa-picked]'); await pd.waitForTimeout(150);
  expect('New look check card: shows only because the OUT empties the box (check is off for this person)', /will be empty/.test(await pd.textContent('#adjust')) && !!(await pd.$('[data-cfm="1"]')));
  await pd.click('[data-cfm="1"]'); await pd.waitForTimeout(150);
  let dpk = Object.values((await DS()).picks)[0];
  expect('Picker view: Picked 3 = an OUT of 3 from AR-C1-R1, list ticked, stock and box down', dpk.lines['DN-185x80-BK'].picked === 3 && (await DS()).stock['DN-185x80-BK'] === 0 && (await DS()).shelf['AR-C1-R1|DN-185x80-BK'].qty === 0);
  expect('Picker view: then the next net', /190 × 80 Grey/.test(await pd.textContent('.nl-nnet')));
  await pd.click('[data-pa-picked]'); await pd.waitForTimeout(150);
  dpk = Object.values((await DS()).picks)[0];
  expect('New look: a normal OUT saves at once, no check card', dpk.lines['DN-190x80-GR'].picked === 2 && !(await pd.$('[data-cfm]')) && !(await pd.$('.nl-next')));
  await pd.click('[data-act="TAKEOUT"]'); await pd.waitForTimeout(100);
  expect('Your jobs: nothing left to pick', /Nothing waiting/.test(await pd.textContent('.nl-jobs')));
  await pd.close();

  if (errors.length) { failed++; console.log('FAIL  page errors: ' + errors.join(' | ')); }

  await browser.close();
  console.log(failed ? failed + ' FAILED' : 'All scan tests passed.');
  process.exit(failed ? 1 : 0);
})();
