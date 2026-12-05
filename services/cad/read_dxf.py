# -*- coding: utf-8 -*-
"""2D drawing reader for the ESTIMATED takeoff, ported from the Khối's app (backend/cad/doc_dxf.py, reader 1.1).

A 2D plan has no heights: the reader only recognises objects by the layer / hatch / block convention (design.dwg_convention, the
default set «Revit xuất — Cát Tường», seed S95) and measures in 2D: wall pieces (thickness × length), plaster strips, floor areas,
doors (blocks). The API multiplies by the storey height the user confirms. Sections and elevations only give level texts ("+3.300"
with the storey name) to suggest storey heights. No database, no network.

Run:  python -I read_dxf.py --request <request.json>
  Request: {"protocol": 1, "out_path": "...json", "convention": {<the "doc" part of the convention>},
            "sheets": [{"sheet_no": 1, "path": "...dxf", "kind": "PLAN|SECTION|ELEVATION|OTHER", "name": "file name"}]}
  Stdout: {"progress": {sheet_no, stage, done, total, rss_mb, peak_rss_mb}} lines; last {"done": {ok, message, peak_rss_mb, sec_total, n_ok, n_sheets}}
  out_path: {"protocol": 1, "tool": "...", "sheets": [per sheet: {sheet_no, ok, kind, sec, peak_rss_mb, levels: [{name, elev}],
            and for plans units, scale, n_entities, n_hatch, unknown_hatch, view_level, grids, walls: [{t, area, L, box, dir, how}],
            plaster: [{area, L, box, ext, zone: INSIDE|OUTSIDE|LOGGIA|WC|SHAFT}], floors: [{finish, name, area, box}],
            openings: [{family, type, ref, view, x, y, rot, box, w, h, sill, kind: DOOR|WINDOW, ext, wall_t}], brick_area, brick_rest,
            conc_area, outline_area, outline_perimeter, outline_close_used} or {sheet_no, ok: false, kind, error}]}
Hatch rule codes are the convention's own data (TUONG_XAY wall, TRAT plaster, BE_TONG concrete, LAT floor finish).
"""
import collections
import gc
import json
import math
import os
import re
import sys
import time

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    except Exception:
        pass

VERSION = "2D reader 1.1"
WALL, PLASTER, CONCRETE, FLOOR = "TUONG_XAY", "TRAT", "BE_TONG", "LAT"

try:
    import psutil
    _P = psutil.Process()
except Exception:
    _P = None

_PEAK = [0]


def rss_mb():
    if _P is None:
        return None
    try:
        v = _P.memory_info().rss // (1024 * 1024)
        _PEAK[0] = max(_PEAK[0], v)
        return v
    except Exception:
        return None


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


DEFAULTS = {
    "unit_scale_to_m": None,                 # None → from $INSUNITS; missing or 0 → mm
    "hatch_layers": ["A-PATT"],              # empty = every layer
    "opening_layers": ["A-DOOR"],
    "grid_layers": ["A-GRID"],
    "level_text_layers": ["A-GRID"],
    "hatch_rules": [
        {"code": WALL, "name": "Tường xây — gạch chéo 45°", "match": {"n_lines": 1, "angles": [45]}},
        {"code": PLASTER, "name": "Lớp trát 15 mm", "match": {"min_lines": 3, "first_offset_y": 20}},
        {"code": CONCRETE, "name": "Bê tông (cột, vách của tệp kết cấu liên kết)", "match": {"min_lines": 3, "first_offset_y": 102}},
        {"code": FLOOR, "finish": "GO", "name": "Sàn nhựa / gỗ vân gỗ", "match": {"dash": [100, -700]}},
        {"code": FLOOR, "finish": "S01", "name": "Gạch 800x800", "match": {"grid_spacing": 800}},
        {"code": FLOOR, "finish": "S02", "name": "Gạch 600x600", "match": {"grid_spacing": 600}},
        {"code": FLOOR, "finish": "S08", "name": "Gạch 500x500", "match": {"grid_spacing": 500}},
        {"code": FLOOR, "finish": "S04", "name": "Gạch 400x400", "match": {"grid_spacing": 400}},
        {"code": FLOOR, "finish": "S03", "name": "Gạch 300x300", "match": {"grid_spacing": 300}},
    ],
    "wall_thickness_mm": [100, 150, 200, 250, 300, 350],
    "wall_snap_tol_mm": 20,
    "wall_open_shrink_mm": 12,
    "min_piece_m2": 0.0002,
    "plaster_thickness_mm": 15,
    "exterior_tol_m": 0.12,
    "outline_close_m": 0.6,
    "outline_fill_m": 0,
    "outline_close_max_m": 3.0,
    "outline_min_fill": 0.6,
    "outline_logia_m": 1.5,
    "plaster_side_ring_m": 0.05,
    "opening_ext_reach_m": 0.3,
    "plaster_min_room_m2": 1.0,
    # Plaster next to these finishes (WC tiles) is tiled wall: the as-built record of house K does not count it as plaster.
    "plaster_skip_finish": ["S03"],
    "opening_block": {
        "regex": r"^(?P<family>.*?) - (?P<type>.*?)-(?P<ref>[^-]+)(?:-(?P<view>.*))?$",
        "exclude_family_prefix": ["System Panel", "Rectangular Mullion", "Curtain", "Top Rail"],
        "window_regex": r"(CS_|Window|Louver)",
        "elevator_regex": r"^VTK_TM",
        "sliding_regex": r"MoTruot",
        "frame_extra_mm": 40,
        "frame_tol_mm": 30,
        "near_wall_m": 0.8,
    },
    "level_regex": r"^(TẦNG|TANG|HẦM|HAM|MÁI|MAI|TUM|SÂN|SAN|KT|LEVEL)",
}


def config(cfg):
    c = json.loads(json.dumps(DEFAULTS))
    for k, v in (cfg or {}).items():
        if k == "opening_block" and isinstance(v, dict):
            c["opening_block"].update(v)
        else:
            c[k] = v
    return c


def unit_scale(doc, cfg):
    if cfg.get("unit_scale_to_m"):
        return float(cfg["unit_scale_to_m"]), "cấu hình"
    u = doc.header.get("$INSUNITS", 0) if doc is not None else 0
    return {1: (0.0254, "in"), 4: (0.001, "mm"), 5: (0.01, "cm"), 6: (1.0, "m")}.get(u, (0.001, "mm (giả định)"))


def hatch_signature(h):
    """Pattern signature: line count, angles, grid spacing, first line y offset, first dash."""
    if not h.pattern or not h.pattern.lines:
        return {"solid": bool(h.dxf.solid_fill), "n": 0}
    ls = h.pattern.lines
    angs = sorted({round(l.angle) % 180 for l in ls})
    dashes = [list(l.dash_length_items) for l in ls]
    sig = {"n": len(ls), "angles": angs, "first_offset_y": round(abs(ls[0].offset[1])), "dash": [round(x) for x in dashes[0][:2]] if dashes and dashes[0] else []}
    if len(ls) == 2 and all(not d for d in dashes) and angs == [0, 90]:
        sig["grid_spacing"] = round(max(abs(ls[0].offset[0]) + abs(ls[0].offset[1]), abs(ls[1].offset[0]) + abs(ls[1].offset[1])))
    if len(ls) == 1:
        sig["spacing"] = round(math.hypot(*ls[0].offset))
    sig["any_dash"] = sorted({tuple(round(x) for x in d[:2]) for d in dashes if d})
    return sig


def matches(sig, m):
    if "solid" in m:
        return bool(sig.get("solid")) == bool(m["solid"])
    if sig.get("n", 0) == 0:
        return False
    if "n_lines" in m and sig["n"] != m["n_lines"]:
        return False
    if "min_lines" in m and sig["n"] < m["min_lines"]:
        return False
    if "angles" in m and sig["angles"] != sorted(int(a) % 180 for a in m["angles"]):
        return False
    if "first_offset_y" in m and sig.get("first_offset_y") != round(m["first_offset_y"]):
        return False
    if "grid_spacing" in m and sig.get("grid_spacing") != round(m["grid_spacing"]):
        return False
    if "dash" in m and tuple(round(x) for x in m["dash"]) not in [tuple(x) for x in sig.get("any_dash", [])]:
        return False
    return True


def signature_label(sig):
    if sig.get("n", 0) == 0:
        return "tô đặc" if sig.get("solid") else "không mẫu"
    s = f"{sig['n']} đường, góc {'/'.join(map(str, sig['angles']))}"
    if "grid_spacing" in sig:
        s += f", lưới {sig['grid_spacing']}"
    elif sig.get("spacing"):
        s += f", cách {sig['spacing']}"
    if sig.get("dash"):
        s += f", nét {sig['dash']}"
    return s


def hatch_shape(h, k, Polygon, make_valid, EP):
    rings = []
    try:
        paths = list(EP.from_hatch(h))
    except Exception:
        return None
    for p in paths:
        pts = [(v.x * k, v.y * k) for v in p.flattening(5 * (0.001 / k) if k else 5)]
        if len(pts) >= 3:
            pg = make_valid(Polygon(pts))
            if not pg.is_empty:
                rings.append(pg)
    if not rings:
        return None
    g = rings[0]
    for r in rings[1:]:
        g = g.symmetric_difference(r)      # even-odd: holes inside the hatch
    return make_valid(g)


def r4(x):
    return round(float(x) + 0.0, 4)


def box4(b):
    return [r4(b[0]), r4(b[1]), r4(b[2]), r4(b[3])]


UNI = re.compile(r"\\U\+([0-9A-Fa-f]{4})")


def decode_text(s):
    return UNI.sub(lambda m: chr(int(m.group(1), 16)), s or "")


LEVEL = re.compile(r"^[±+]?\s*([+\-−]?)\s*(\d+)[.,](\d{3})$")


def read_levels(path, cfg):
    """Storey levels from texts on level_text_layers, streamed (little RAM): '+5.800' / '±0.000' / '±-3.500' paired with the storey
    name just above (Revit splits one name into several MTEXT pieces on a row: 'T' + 'Ầ' + 'NG 1')."""
    from ezdxf.addons import iterdxf
    layers = set(cfg.get("level_text_layers") or [])
    texts = []
    doc = iterdxf.opendxf(path)
    try:
        for e in doc.modelspace(types=["MTEXT", "TEXT"]):
            if layers and e.dxf.layer not in layers:
                continue
            try:
                t = e.plain_text() if e.dxftype() == "MTEXT" else e.dxf.text
            except Exception:
                t = e.text if e.dxftype() == "MTEXT" else ""
            t = decode_text(t).strip()
            if not t:
                continue
            p = e.dxf.insert
            texts.append((p.x, p.y, t))
    finally:
        doc.close()
    levels = []
    for x, y, t in texts:
        m = LEVEL.match(t.replace(" ", ""))
        if m:
            v = int(m.group(2)) + int(m.group(3)) / 1000
            if m.group(1) in ("-", "−") or t.replace(" ", "").startswith("-"):
                v = -v
            levels.append((x, y, v))
    rows = collections.defaultdict(list)
    for x, y, t in texts:
        if LEVEL.match(t.replace(" ", "")):
            continue
        rows[round(y / 30)].append((x, y, t))
    names = []
    for _, ds in rows.items():
        ds.sort()
        groups = [[ds[0]]]
        for it in ds[1:]:
            if it[0] - groups[-1][-1][0] <= 600:
                groups[-1].append(it)
            else:
                groups.append([it])
        for c in groups:
            names.append((c[0][0], sum(i[1] for i in c) / len(c), "".join(i[2] for i in c).strip()))
    name_re = re.compile(cfg.get("level_regex") or DEFAULTS["level_regex"], re.I)
    out = {}
    for x, y, v in levels:
        cands = [(abs(ty - y), tx, tt) for tx, ty, tt in names if 0 < ty - y <= 1200 and abs(tx - x) <= 1500 and name_re.search(tt)]
        if not cands:
            continue
        nm = re.sub(r"\s+", " ", min(cands)[2]).upper()
        if nm not in out:
            out[nm] = round(v, 3)
    return [{"name": n, "elev": e} for n, e in sorted(out.items(), key=lambda a: a[1])]


def read_grids(msp, k, cfg):
    layers = set(cfg.get("grid_layers") or [])
    lines = []
    tags = []
    for e in msp:
        if layers and e.dxf.layer not in layers:
            continue
        t = e.dxftype()
        if t == "LINE":
            a, b = e.dxf.start, e.dxf.end
            if math.hypot(b.x - a.x, b.y - a.y) * k >= 3:
                lines.append((a.x * k, a.y * k, b.x * k, b.y * k))
        elif t in ("MTEXT", "TEXT"):
            try:
                s = decode_text(e.plain_text() if t == "MTEXT" else e.dxf.text).strip()
            except Exception:
                continue
            if 0 < len(s) <= 6 and not LEVEL.match(s.replace(" ", "")):
                p = e.dxf.insert
                tags.append((p.x * k, p.y * k, s))
    out = []
    for x0, y0, x1, y1 in lines:
        best = None
        for px, py, s in tags:
            d = min(math.hypot(px - x0, py - y0), math.hypot(px - x1, py - y1))
            if d <= 2.5 and (best is None or d < best[0]):
                best = (d, s)
        if best is None:
            continue
        # The API's grid logic tests x0 == x1 or y0 == y1, so snap nearly straight axes.
        if abs(x1 - x0) <= 0.01 * abs(y1 - y0):
            x0 = x1 = (x0 + x1) / 2
        elif abs(y1 - y0) <= 0.01 * abs(x1 - x0):
            y0 = y1 = (y0 + y1) / 2
        out.append({"tag": best[1], "x0": r4(x0), "y0": r4(y0), "x1": r4(x1), "y1": r4(y1)})
    longest = {}
    for g in out:
        L = math.hypot(g["x1"] - g["x0"], g["y1"] - g["y0"])
        if g["tag"] not in longest or L > longest[g["tag"]][0]:
            longest[g["tag"]] = (L, g)
    return [v[1] for v in longest.values()][:500]


def opening_size(fam, typ, ob):
    """(width m, height m, sill m, DOOR|WINDOW) from the numbers in the Revit type name; None when it carries none."""
    nums = [int(x) for x in re.findall(r"\d{3,4}", typ or "")]
    if not nums:
        return None
    if re.search(ob["elevator_regex"], fam) and len(nums) >= 4:
        return nums[2] / 1000, nums[3] / 1000, 0.0, "DOOR"
    window = bool(re.search(ob["window_regex"], fam))
    w, h = nums[0] / 1000, (nums[1] / 1000 if len(nums) >= 2 else None)
    if h is None:
        return None
    sill = nums[2] / 1000 if len(nums) >= 3 and window else 0.0
    return w, h, sill, ("WINDOW" if window else "DOOR")


def read_plan(path, cfg, progress):
    import ezdxf
    import ezdxf.bbox
    import shapely
    import shapely.prepared
    from ezdxf import path as EP
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    from shapely.validation import make_valid

    doc = ezdxf.readfile(path)
    msp = doc.modelspace()
    k, unit = unit_scale(doc, cfg)
    progress("HATCH")
    hatch_layers = set(cfg.get("hatch_layers") or [])
    opening_layers = set(cfg.get("opening_layers") or [])
    rules = cfg["hatch_rules"]
    rec = {WALL: [], PLASTER: [], CONCRETE: [], FLOOR: []}
    unknown = collections.Counter()
    n_hatch = 0
    n_ent = 0
    for h in msp:
        n_ent += 1
        if h.dxftype() != "HATCH":
            continue
        if hatch_layers and h.dxf.layer not in hatch_layers:
            continue
        n_hatch += 1
        sig = hatch_signature(h)
        r = next((x for x in rules if matches(sig, x.get("match") or {})), None)
        if r is None:
            unknown[signature_label(sig)] += 1
            continue
        g = hatch_shape(h, k, Polygon, make_valid, EP)
        if g is None or g.area <= 0:
            continue
        if r["code"] == FLOOR:
            rec[FLOOR].append((r.get("finish") or "?", r.get("name") or "", g))
        elif r["code"] in rec:
            rec[r["code"]].append(g)
        else:
            unknown[f"quy ước {r['code']}"] += 1
    rss_mb()
    progress("OPENINGS")
    ob = cfg["opening_block"]
    block_re = re.compile(ob["regex"])
    openings = []
    view_levels = collections.Counter()
    for e in msp.query("INSERT"):
        m = block_re.match(e.dxf.name)
        if m and m.groupdict().get("view"):
            view_levels[m.group("view").strip()] += 1
        if opening_layers and e.dxf.layer not in opening_layers:
            continue
        if not m:
            continue
        fam, typ = m.group("family"), m.group("type")
        if any(fam.startswith(p) for p in ob["exclude_family_prefix"]):
            continue
        ip = e.dxf.insert
        try:
            bb = ezdxf.bbox.extents(list(e.virtual_entities()))
            box = [bb.extmin.x * k, bb.extmin.y * k, bb.extmax.x * k, bb.extmax.y * k] if bb.has_data else None
        except Exception:
            box = None
        d = opening_size(fam, typ, ob)
        openings.append({"family": fam, "type": typ, "ref": m.group("ref"), "view": (m.groupdict().get("view") or "").strip() or None,
                         "x": r4(ip.x * k), "y": r4(ip.y * k), "rot": round(float(e.dxf.rotation), 2), "box": box4(box) if box else None,
                         "w": d[0] if d else None, "h": d[1] if d else None, "sill": d[2] if d else None, "kind": d[3] if d else None})
    rss_mb()
    # Each 45° hatch is one cut wall piece; split it by thickness class.
    progress("WALLS")
    classes = sorted(int(t) for t in cfg["wall_thickness_mm"])
    tol = float(cfg["wall_snap_tol_mm"])
    shrink = float(cfg["wall_open_shrink_mm"]) / 1000
    min_piece = float(cfg["min_piece_m2"])
    walls = []

    def snap(t):
        c = min(classes, key=lambda x: abs(x - t))
        return c if abs(c - t) <= tol else None

    def add(pc, t, how):
        if pc.is_empty or pc.area < min_piece:
            return
        for q in getattr(pc, "geoms", [pc]):
            if q.area < min_piece or q.geom_type not in ("Polygon",):
                continue
            b = q.bounds
            walls.append({"t": t, "area": round(q.area, 6), "L": round(q.area / (t / 1000), 4), "box": box4(b),
                          "dir": "x" if (b[2] - b[0]) >= (b[3] - b[1]) else "y", "how": how})

    rest_area = 0.0
    for g in rec[WALL]:
        mr = g.minimum_rotated_rectangle
        xs, ys = mr.exterior.coords.xy
        side = min(math.dist((xs[0], ys[0]), (xs[1], ys[1])), math.dist((xs[1], ys[1]), (xs[2], ys[2])))
        if mr.area and g.area / mr.area >= 0.95 and snap(side * 1000):
            add(g, snap(side * 1000), "rect")
            continue
        left = shapely.set_precision(make_valid(g), 1e-4)
        for t in sorted(classes, reverse=True):
            r = t / 2000 - shrink
            try:
                part = shapely.set_precision(left.buffer(-r, join_style=2).buffer(r, join_style=2), 1e-4).intersection(left)
                part = shapely.set_precision(make_valid(part), 1e-4)
                if part.area > 1e-4:
                    add(part, t, "open")
                    left = shapely.set_precision(make_valid(left.difference(part.buffer(0.002, join_style=2))), 1e-4)
            except Exception:
                tt = snap(2 * left.area / left.length * 1000) if left.length else None
                add(left, tt or classes[0], "est")
                left = Polygon()
                break
        if left.area > min_piece:
            add(left, classes[0], "rest")
            rest_area += left.area
    rss_mb()
    # Plaster strips: the side of the strip that touches air, against the building outline O (closed by growing then shrinking, the radius
    # rising to 3 m while O stays under outline_min_fill of the box) and the envelope E that also closes loggias. Air outside O and E → OUTSIDE,
    # inside E → LOGGIA; next to WC tiles → WC (tiled, not plastered); facing a closed void < plaster_min_room_m2 without floor → SHAFT; else
    # INSIDE. The older rule (strip centre within exterior_tol_m of the outline) overcounted outside plaster on house K by 75 %.
    progress("PLASTER_FLOORS")
    plaster_t = float(cfg["plaster_thickness_mm"]) / 1000
    strips = [q for pc in rec[PLASTER] if not pc.is_empty for q in getattr(pc, "geoms", [pc]) if q.geom_type == "Polygon" and q.area > min_piece]
    plaster = [{"area": round(q.area, 6), "L": round(q.area / plaster_t, 4), "box": box4(q.bounds), "ext": False, "zone": "INSIDE"} for q in strips]
    solids = rec[WALL] + rec[CONCRETE] + rec[PLASTER]
    outline_area = 0.0
    perimeter = None
    radius = None
    if solids:
        solid = unary_union(solids)
        door_boxes = [shapely.box(*o["box"]) for o in openings if o["box"]]
        g_out = unary_union([solid] + door_boxes)
        bb = g_out.bounds
        box_area = max((bb[2] - bb[0]) * (bb[3] - bb[1]), 1e-9)

        def closed_outline(r):
            a = g_out.buffer(r, join_style=2).buffer(-r, join_style=2)
            if a.is_empty:
                return None
            big = max(getattr(a, "geoms", [a]), key=lambda x: x.area)
            return Polygon(big.exterior.coords)

        fill = float(cfg.get("outline_fill_m") or 0)
        radius = fill if fill > 0 else float(cfg["outline_close_m"])
        O = closed_outline(radius)
        while O is not None and O.area < float(cfg.get("outline_min_fill") or 0.6) * box_area and radius < float(cfg.get("outline_close_max_m") or 3.0):
            radius = round(radius + 0.4, 2)
            O = closed_outline(radius)
        if O is not None:
            E = closed_outline(max(float(cfg.get("outline_logia_m") or 1.5), radius)) or O
            outline_area = O.area
            perimeter = E.length
            ring = float(cfg.get("plaster_side_ring_m") or 0.05)
            skip = set(cfg.get("plaster_skip_finish") or [])
            wc = [g for f, _n, g in rec[FLOOR] if f in skip]
            wc_u = unary_union(wc).buffer(0.03) if wc else None
            solid_pieces = [x for g in solids for x in getattr(g, "geoms", [g]) if x.geom_type == "Polygon" and not x.is_empty]
            solid_tree = shapely.STRtree(solid_pieces)
            O_prep = shapely.prepared.prep(O)
            small = float(cfg.get("plaster_min_room_m2") or 0)
            if small > 0:
                voids = O.difference(unary_union([solid] + [b.buffer(0.05) for b in door_boxes]))
                shafts = [x for x in getattr(voids, "geoms", [voids]) if x.geom_type == "Polygon" and x.area < small]
                floor_u = unary_union([g for _f, _n, g in rec[FLOOR]]) if rec[FLOOR] else None
                shafts = [x for x in shafts if floor_u is None or x.intersection(floor_u).area < 0.3 * x.area]
                shaft_tree = shapely.STRtree(shafts) if shafts else None
            else:
                shafts, shaft_tree = [], None
            for q, s in zip(strips, plaster):
                vq = q.buffer(ring, join_style=2)
                near = [solid_pieces[j] for j in solid_tree.query(vq)]
                air = vq.difference(unary_union(near)) if near else vq
                if air.is_empty or air.area < 1e-7:
                    continue
                if wc_u is not None and air.intersection(wc_u).area > 0.4 * air.area:
                    s["zone"] = "WC"
                    continue
                if O_prep.contains(air):
                    if shaft_tree is not None:
                        ds = [shafts[j] for j in shaft_tree.query(air)]
                        if ds and sum(x.intersection(air).area for x in ds) > 0.5 * air.area:
                            s["zone"] = "SHAFT"
                    continue
                out = air.difference(O)
                if out.area > 0.5 * air.area:
                    s["zone"] = "OUTSIDE" if out.difference(E).area >= 0.5 * out.area else "LOGGIA"
                    s["ext"] = s["zone"] == "OUTSIDE"
            for o in openings:  # an outside door: its box grown 0.3 m (over half a wall) reaches past O
                o["ext"] = bool(o["box"]) and shapely.box(*o["box"]).buffer(float(cfg.get("opening_ext_reach_m") or 0.3)).difference(O).area > 1e-4
    floors = [{"finish": f, "name": n, "area": round(g.area, 6), "box": box4(g.bounds)} for f, n, g in rec[FLOOR]]

    def box_dist(b, x, y):
        return math.hypot(max(b[0] - x, 0, x - b[2]), max(b[1] - y, 0, y - b[3]))

    sliding = re.compile(ob["sliding_regex"])
    # Wall thickness at an opening: a window or sliding block is wall + frame, else take the nearest walls.
    for o in openings:
        t = None
        if o["w"] and (o["kind"] == "WINDOW" or sliding.search(o["family"])) and o["box"]:
            bx = o["box"]
            dx, dy = bx[2] - bx[0], bx[3] - bx[1]
            across = dy if abs(dx - o["w"]) < abs(dy - o["w"]) else dx
            v = across * 1000 - float(ob["frame_extra_mm"])
            c = min(classes, key=lambda x: abs(x - v))
            t = c if abs(c - v) <= float(ob["frame_tol_mm"]) else None
        if t is None and walls:
            near = sorted(walls, key=lambda wl: box_dist(wl["box"], o["x"], o["y"]))[:2]
            if near and box_dist(near[0]["box"], o["x"], o["y"]) < float(ob["near_wall_m"]):
                t = collections.Counter(wl["t"] for wl in near).most_common(1)[0][0]
        o["wall_t"] = t
    grids = read_grids(msp, k, cfg)
    conc = unary_union(rec[CONCRETE]).area if rec[CONCRETE] else 0.0
    brick = unary_union(rec[WALL]).area if rec[WALL] else 0.0
    del doc, msp, rec, solids
    gc.collect()
    return {
        "units": unit, "scale": k, "n_entities": n_ent, "n_hatch": n_hatch, "unknown_hatch": dict(unknown.most_common(30)),
        "view_level": view_levels.most_common(1)[0][0] if view_levels else None,
        "grids": grids, "walls": walls, "plaster": plaster, "floors": floors, "openings": openings,
        "brick_area": round(brick, 4), "brick_rest": round(rest_area, 4), "conc_area": round(conc, 4), "outline_area": round(outline_area, 4),
        "outline_perimeter": round(perimeter, 4) if perimeter is not None else None, "outline_close_used": radius,
    }


def main(req_path):
    t0 = time.time()
    with open(req_path, encoding="utf-8") as f:
        req = json.load(f)
    cfg = config(req.get("convention") or {})
    out = {"protocol": 1, "tool": VERSION, "sheets": []}
    total = len(req["sheets"])
    n_ok = 0
    for i, s in enumerate(req["sheets"]):
        no = s["sheet_no"]
        t1 = time.time()
        res = {"sheet_no": no, "ok": True, "kind": s.get("kind") or "OTHER"}

        def progress(stage, no=no, i=i):
            emit({"progress": {"sheet_no": no, "stage": stage, "done": i, "total": total, "rss_mb": rss_mb(), "peak_rss_mb": _PEAK[0]}})

        try:
            progress("OPEN")
            if res["kind"] in ("SECTION", "ELEVATION"):
                res["levels"] = read_levels(s["path"], cfg)
            else:
                res.update(read_plan(s["path"], cfg, progress))
                if res["kind"] == "OTHER":
                    res["kind"] = "PLAN" if res["walls"] or res["floors"] else "OTHER"
                res["levels"] = read_levels(s["path"], cfg) if res["kind"] == "OTHER" else []
            n_ok += 1
        except Exception as e:  # one broken sheet never fails the whole takeoff
            res = {"sheet_no": no, "ok": False, "kind": s.get("kind") or "OTHER", "error": f"{type(e).__name__}: {str(e)[:300]}"}
        res["sec"] = round(time.time() - t1, 1)
        res["peak_rss_mb"] = _PEAK[0] or rss_mb()
        out["sheets"].append(res)
        gc.collect()
    tmp = req["out_path"] + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    os.replace(tmp, req["out_path"])
    emit({"done": {"ok": n_ok > 0, "message": None if n_ok else "Không đọc được bản vẽ nào", "peak_rss_mb": _PEAK[0] or rss_mb(),
                   "sec_total": round(time.time() - t0, 1), "n_ok": n_ok, "n_sheets": total}})
    if not n_ok:
        emit({"error": {"code": "BAD_FILE", "message": "Không đọc được bản vẽ nào"}})
    return 0 if n_ok else 2


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--request":
        sys.exit(main(sys.argv[2]))
    sys.stderr.write("usage: python -I read_dxf.py --request <request.json>\n")
    sys.exit(64)
