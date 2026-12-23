# Doornet rack layout v8 (one colour per box, 22 Nov 2026)

Owner decision 22 Nov 2026: pickers could not tell the colours apart in the shared 3-colour boxes, so every box now holds one size in one colour, and door nets use a 4th rack (D). The app (`data/doornets.js`), labels, side signs and the rack layout sheet follow this layout. The v7 plan below is kept as history.

## The rules (what a picker learns)

1. **Sizes go in number order** across all 4 racks, from 185x80 at the start of AR to 250x150 at the end of DL. Walking order: AR, AL, BR, BL, CR, CL, DR, DL. Each side has a sign with its range.
2. **Every box holds one size in one colour.** Each row holds two sizes: one in C1-C3, the next in C4-C6 (smaller size on the left). Colours always Black, Brown, Grey left to right.
3. **Fast sizes at waist and chest height:** on each side the 2 fastest sizes sit on R3, the next 2 on R4, then R2. The slowest go on R1 (floor) and R5 (top).
4. **210x100 is the one exception:** AR C1-C3 (one column per colour), rows R2-R4, picked from R3; R2 and R4 are its backups. Extra 210x100 nets sit on top of the racks (TOP).

## Sides

| Side | Sizes |
|---|---|
| AR | 185x80 to 185x110 + 210x100 (C1-C3, R2-R4) |
| AL | 185x115 to 190x115 |
| BR | 190x120 to 195x120 |
| BL | 200x70 to 200x115 |
| CR | 200x120 to 205x115 |
| CL | 205x120 to 210x120 |
| DR | 215x80 to 220x80 |
| DL | 220x85 to 250x150 |

* 4 racks x 2 sides x 6 columns x 5 rows = **240 boxes, all used**: 77 sizes x 3 colours + 9 boxes of 210x100. No R6 boxes.
* Racks E onward hold window nets; exhaust nets are on the inside racks O, P, Q (see the window layout below).
* `window.LAYOUT_MOVES` in `data/doornets.js` records where the nets of each old v7 box went. If a box number was kept under an old box, the Stock page shows **Rack change: move box numbers** and a manager moves them in one go (two BOXQTY events per net, reason "Rack change"; totals stay the same).

## Window and exhaust racks v3 (owner approved 19 Dec 2026, in the app from app 26.1)

Source: the owner's plan workbook `Window_rack_plan_v3_inside_outside.xlsx` ("Every box" tab). `tools/make-windownets.py` turns it and the SKU master into `data/windownets.js`. No sales numbers are copied into the repo.

1. **One size per column, one colour per row.** R3 Black, R4 Grey, R2 Cream, R1 White. **R5 = Returns**: kept empty for now (labelled RETURNS), not a stock box.
2. **Sizes small to big** (the order uses the small number first). On screens and labels a size is written **as the Amazon SKU writes it** (owner 23 Dec 2026): 90x120, 3x2.5 ft, 30x25. No H or W for windows. Feet sizes sit next to their cm twin (3x4 ft right after 90x120).
3. **Inside room: racks O, P, Q** (exhaust), each with a **F**ront face (towards packing) and a **B**ack face, read left to right as faced: OF, PF, QF (20x20 to 35x45), walk round the Q end, QB, PB, OB (35x50 to 50x90). Q is by the main door, O by the back door to rack N.
4. **Outside: racks E to N** (windows), ER, EL ... NL, small to big.
5. **No box size.** Window boxes hold what fits; the count is what the app keeps. The top of the racks is kept as boxes counted one by one, above the side of that size ("top above HR").
6. **Top only:** Yellow exhaust nets, and window sizes that have no rack column (made to order), are kept only on top.

* 26 sides x 6 columns x 5 rows = **780 boxes**: 624 stock boxes (156 sizes x 4 colours) + 156 Returns boxes.
* 156 sizes on the racks (all 55 feet sizes, 36 exhaust sizes, 65 cm sizes). Ids: `WN-90x120-BK`, feet `WN-3x4FT-BK`; colours BK, GR, CR, WH, YW.
* Window racks switch (Owner, Settings): Off (only the Owner), Managers, Everyone. Code.gs v26 refuses window nets for the others.

---

# Doornet rack layout v7 (final, 9 Nov 2026)

Agreed with the owner on 9 Nov 2026 for a 2-week trial. The app (`data/doornets.js`), labels and scanning all follow this layout.

## The five rules (what a picker learns)

1. **Sizes go in number order** from 185×80 at the start of rack A to 250×150 at the end of rack C. Each side has a sign with its range.
2. **210×100 is the one exception.** It owns columns C1–C3 of side AR (Black, Brown, Grey, one column each), right at the entrance. Pick only from **R3**; the other boxes in those columns are its backups.
3. **Popular sizes sit on the middle shelves R2–R4** (knee to chest) of their side, one box per color.
4. **Slow sizes sit on the floor R1 and the top shelf R5** of their side. The 33 slowest sizes share one box with 3 bins.
5. **Colors are always Black, Brown, Grey, left to right**, in boxes and in bins. **R6 is backup only**; pickers never pick from it.

## Sides

| Side | Sizes |
|---|---|
| AR | 185×80 to 185×110 + 210×100 (C1–C3) |
| AL | 185×115 to 195×90 |
| BR | 195×95 to 200×105 |
| BL | 200×110 to 210×75 |
| CR | 210×80 to 215×105 |
| CL | 215×110 to 250×150 |

Walking order from the main entrance: AR → AL → BR → BL → CR → CL. Racks D onward are free for window and exhaust nets.

## Boxes

* 3 racks × 2 sides × 6 columns × 6 rows = **216 slots, all used**.
* Own box: 20 nets of one color. 3-bin box: 21 nets of one size (Black | Brown | Grey bins, split by sales). R6 box: 25.
* 45 sizes have one box per color (210×100 + 44). 33 slowest sizes use 3-bin boxes (about 15% of sales).
* On each side, the 6 fastest sizes of that side's range get R2–R4; the rest go to R1/R5.
* R6 holds a backup of the fastest net picked in the column below it. 210×100 has 5 backups per color in its own column.
* Days of stock on the rack: 210×100 17–20 days, everything else 14 days or more (sales include FBA, so real cover is longer).

## Refill and first made, first shipped

1. **Pick** only from the pick box.
2. **Pick box empty:** scan SWAP and bring down its backup (oldest production date first). No backup: scan EMPTY.
3. **Every 3–4 days:** the Refill list shows every empty box in walking order and the oldest second-floor batch to take. Fill it, scan REFILL and the box.
4. **New production** goes to the second floor (`2F`) or into an empty box. A box is never topped up while it still has older nets. 3-bin boxes: new nets to the back, pick from the front.
5. **Labels:** the shelf label (location, PICK/BACKUP) never moves; the box tag (batch, production date) travels with the box.

## How we got here

| Plan | Idea | Why we moved on |
|---|---|---|
| v4, 5 racks | Every net its own box, extra boxes for fast sizes | Too much rack space; racks are a pick face, bulk stays on the second floor |
| 3 racks, speed first | Fastest sizes at waist height near the entrance | Prime shelves all went to 210×100 |
| 3 racks, pairs | Every size an easy pick box plus a paired backup | Too many box types; hard for pickers to build a mental map |
| **v7, number order** | Number order, speed decides height inside each side, one exception | Chosen |


## Change 11 Nov 2026: no R6 boxes, extra stock on top
* The owner keeps R1-R5 and C1-C6 exactly as above. There is no second floor and, for now, no R6 boxes.
* Extra stock sits on a platform on top of the racks (above R5, over C4-C6). Its exact places and first-in-first-out there are decided later. In the app this is one location, `TOP`.
* The app hides the 36 planned R6 boxes (`USE_R6 = false` in `app.js`); they stay in `data/doornets.js` for later. 210x100 keeps its backups in AR C1-C3 (R1, R2, R4, R5).
* Boxes hold whatever is really there (20, 8, 5 or none). The app keeps one total per net; part-full or empty boxes are normal.
