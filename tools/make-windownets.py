"""Write data/windownets.js from the approved window rack plan (v3, owner 18-19 Dec 2026).

Usage: python3 tools/make-windownets.py /path/to/Window_rack_plan_v3_inside_outside.xlsx /path/to/ArmorX_All_SKUs.xlsx

Reads only the "Every box" tab: box, size, type and colour. Sales numbers in the plan are NOT copied
(this repo is public); sales per day comes from the sheet's Nets tab, as for doors.
R5 of every column stays empty, labelled Returns (owner 19 Dec 2026): it is written as a returns box, not a net box.
From the SKU master (Window Net and Exhaust Net sheets) only the sizes are read: the window sizes that are not on the racks
(made to order) become WINDOW_TOP_SIZES, so IN can offer them (their nets live on top of the racks) without guessing.
Needs openpyxl (pip install openpyxl). Run it again after a layout change; never edit data/windownets.js by hand.
"""
import json
import re
import sys

import openpyxl

COL = {'Black': 'BK', 'Grey': 'GR', 'Cream': 'CR', 'White': 'WH', 'Yellow': 'YW'}
INSIDE = ['OF', 'PF', 'QF', 'QB', 'PB', 'OB']  # walking order inside the room (owner 19 Dec 2026)
OUTSIDE = [r + s for r in 'EFGHIJKLMN' for s in 'RL']  # ER, EL, FR, FL ... NR, NL


def size_key(text):
    """'3x4 ft' -> ('3x4 ft', '3x4FT', True); '90x120' -> ('90x120', '90x120', False). Small number first."""
    m = re.match(r'^\s*([\d.]+)\s*x\s*([\d.]+)\s*(ft)?\s*$', str(text), re.I)
    if not m:
        raise ValueError('bad size %r' % text)
    a, b = float(m.group(1)), float(m.group(2))
    lo, hi = min(a, b), max(a, b)
    num = lambda v: ('%g' % v)
    feet = bool(m.group(3))
    s = num(lo) + 'x' + num(hi)
    return (s + ' ft' if feet else s), (s + 'FT' if feet else s), feet


def sku_list(path):
    """[(display size, colour code, SKU)] from the Window Net and Exhaust Net sheets (sizes and SKUs only, no prices)."""
    wb = openpyxl.load_workbook(path, read_only=True)
    out = []
    for sheet in ('Window Net', 'Exhaust Net'):
        for r in wb[sheet].iter_rows(min_row=2, values_only=True):
            sku = str(r[0] or '').strip()
            m = re.match(r'^MQ-([\d.]+)x([\d.]+)-([A-Z]+)$', sku)
            if not m:
                continue
            a, b = float(m.group(1)), float(m.group(2))
            disp, _key, _f = size_key('%gx%g%s' % (a, b, ' ft' if a < 11 and b < 11 else ''))
            out.append((disp, m.group(3), sku))
    return out


def top_sizes(skus, on_rack):
    return set(d for d, _c, _s in skus if d not in on_rack)


def main(path, skus):
    ws = openpyxl.load_workbook(path, data_only=True)['Every box']
    nets, boxes, returns, ranges, order = {}, {}, [], {}, []
    for r in ws.iter_rows(min_row=2, values_only=True):
        loc, _half, size, _zone, typ, colour, role = r[:7]
        if not loc:
            continue
        side = loc[:2]
        disp, key, feet = size_key(size)
        kind = 'Exhaust' if typ == 'Exhaust' else 'Window'
        if role == 'Extra box':  # R5: kept empty for returns
            returns.append(loc)
            continue
        nid = 'WN-%s-%s' % (key, COL[colour])
        if nid in nets:
            raise ValueError('two boxes for ' + nid)
        nets[nid] = {'id': nid, 'size': disp, 'color': colour, 'type': kind, 'feet': feet, 'perDay': 0, 'kind': 'own', 'band': 'win',
                     'pick': loc, 'backups': [], 'home': 'Pick ' + loc, 'cap': 0, 'refillAt': 2}
        boxes[loc] = {'role': 'pick', 'kind': 'own', 'nets': [nid], 'cap': 0}
        if disp not in order:
            order.append(disp)
        rg = ranges.setdefault(side, [disp, disp])
        rg[1] = disp
    # Yellow exhaust: top of the racks only, above its exhaust face (no box)
    for n in list(nets.values()):
        if n['type'] == 'Exhaust' and n['color'] == 'Black':
            key = n['id'][3:-3]
            yid = 'WN-%s-YW' % key
            nets[yid] = dict(n, id=yid, color='Yellow', pick='TOP', home='Top above ' + n['pick'][:2], topOnly=True, side=n['pick'][:2])
    sl = sku_list(skus)
    for n in nets.values():
        n['skus'] = ', '.join(sorted(set(sk for d, c, sk in sl if d == n['size'] and c == COL[n['color']])))
    rank = lambda d: (lambda m: (float(m.group(1)) * (30 if m.group(3) else 1), float(m.group(2)) * (30 if m.group(3) else 1), 1 if m.group(3) else 0))(re.match(r'^([\d.]+)x([\d.]+)( ft)?$', d))
    tops = top_sizes(sl, set(order))
    # sizes shown the way the Amazon SKU writes them (owner 23 Dec 2026): MQ-3x2.5-BK shows as "3x2.5 ft", MQ-30x35-BK as "30x35".
    # The app keeps its own key small number first (ids, search, size order); only sizes whose SKU puts the bigger number first are listed.
    written = {}
    for d, _c, sk in sl:
        m = re.match(r'^MQ-([\d.]+)x([\d.]+)-', sk)
        w = '%gx%g' % (float(m.group(1)), float(m.group(2))) + (' ft' if d.endswith(' ft') else '')
        if written.setdefault(d, w) != w:
            raise ValueError('two SKU spellings for ' + d + ': ' + written[d] + ' / ' + w)
    sku_sizes = dict((d, w) for d, w in sorted(written.items(), key=lambda x: rank(x[0])) if w != d)
    tops = sorted(tops, key=rank)
    sides = INSIDE + OUTSIDE
    for s in sides:
        if s not in ranges:
            raise ValueError('no boxes on side ' + s)
    walk = lambda n: (sides.index((n.get('side') or n['pick'])[:2]), n['pick'])
    out = sorted(nets.values(), key=lambda n: (order.index(n['size']), ['Black', 'Grey', 'Cream', 'White', 'Yellow'].index(n['color'])))
    js = ['// Window and exhaust nets, rack plan v3 (owner approved 19 Dec 2026). Written by tools/make-windownets.py from the plan Excel: do not edit by hand.',
          '// Inside room: racks O, P, Q in one joined row (O at the far end by the exit to N, Q at the main door end). Front face OF, PF, QF, back face QB, PB, OB,',
          '// all exhaust. Outside racks E-N: windows. One column = one size (small number first; feet sit with their cm twin, feet x 30 = cm).',
          '// Row = colour on every rack: R3 Black, R4 Grey, R2 Cream, R1 White. R5 stays empty, labelled Returns (owner 19 Dec 2026). Yellow exhaust: top only.',
          '// No box sizes and no caps (owner 19 Dec 2026): every box holds what the team counts. Sales per day comes from the sheet (Nets tab).',
          'window.WINDOW_LAYOUT="v3";',
          'window.WINDOWNETS=' + json.dumps(out, separators=(',', ':')) + ';',
          'window.WINDOW_BOXES=' + json.dumps(boxes, separators=(',', ':')) + ';',
          'window.RETURN_BOXES=' + json.dumps(sorted(returns, key=lambda c: (sides.index(c[:2]), c)), separators=(',', ':')) + ';',
          'window.WINDOW_SIDES=' + json.dumps(sides) + ';',
          'window.WINDOW_INSIDE=' + json.dumps(INSIDE) + ';',
          'window.WINDOW_SIDE_RANGES=' + json.dumps(ranges, separators=(',', ':')) + ';',
          'window.WINDOW_SIZE_ORDER=' + json.dumps(order, separators=(',', ':')) + ';',
          '// window sizes in the SKU list that are not on the racks (made to order): kept only on top of the racks when there are any',
          'window.WINDOW_TOP_SIZES=' + json.dumps(tops, separators=(',', ':')) + ';',
          '// sizes whose Amazon SKU puts the bigger number first: shown that way on every screen and label (owner 23 Dec 2026)',
          'window.WINDOW_SKU_SIZES=' + json.dumps(sku_sizes, separators=(',', ':')) + ';']
    sys.stdout.write('%d nets, %d boxes, %d returns boxes, %d sizes on racks, %d sizes top only, %d sizes written bigger first\n' % (len(out), len(boxes), len(returns), len(order), len(tops), len(sku_sizes)))
    with open('data/windownets.js', 'w') as f:
        f.write('\n'.join(js) + '\n')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
