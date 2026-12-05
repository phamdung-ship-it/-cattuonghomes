# -*- coding: utf-8 -*-
"""Layout for the quantity explanation, ported from the Khối's app (backend/bim/dien_giai_ifc.py). No geometry kernel: fast, little RAM.

Reads grid axes (the first IfcGrid; storeys share it), wall axes (the "Axis" representation of IfcWall) and the openings of every
element. Opening boxes are computed by hand from placement + profile + extrusion depth because the geometry iterator segfaults on
IfcOpeningElement (0.9.0.post1), and Revit attaches one opening to several wall pieces and plaster layers, so the server deducts by
the real intersection of the opening box with each element box. No names of people, no properties. Units: m.

Output: {"protocol": 1, "grids": [{tag, x0, y0, x1, y1}],
         "elements": {"<GlobalId>": {"axis": [x0, y0, x1, y1, length], "ops": [{g, k: door|win|hole, w, h, t, fg, b: [xmin, ymin, zmin, xmax, ymax, zmax]}]}},
         "counts": {grids, wall_axes, openings, openings_box}}
CLI: python -I ifc_layout.py <file.ifc> <out.json>
"""
import json
import math
import os
import sys

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    except Exception:
        pass

PROTOCOL = 1
MAX_OPENINGS_PER_ELEMENT = 200


def _np():
    import numpy as np
    return np


def curve_points(c):
    """Points (local, file units) of an axis curve: IfcPolyline, IfcTrimmedCurve on an IfcLine, IfcIndexedPolyCurve."""
    np = _np()
    if c is None:
        return None
    if c.is_a("IfcPolyline"):
        return [list(p.Coordinates) for p in c.Points]
    if c.is_a("IfcIndexedPolyCurve"):
        try:
            return [list(p) for p in c.Points.CoordList]
        except Exception:
            return None
    if c.is_a("IfcTrimmedCurve"):
        b = c.BasisCurve
        if b is not None and b.is_a("IfcLine"):
            p0 = np.array(b.Pnt.Coordinates, dtype=float)
            d = np.array(b.Dir.Orientation.DirectionRatios, dtype=float)
            nd = np.linalg.norm(d)
            if nd == 0:
                return None
            d = d / nd * (b.Dir.Magnitude or 1.0)
            pts = []
            for tr in (c.Trim1, c.Trim2):
                cp = [x for x in tr if hasattr(x, "is_a") and x.is_a("IfcCartesianPoint")]
                if cp:
                    pts.append(list(cp[0].Coordinates))
                    continue
                t = None
                for x in tr:
                    if hasattr(x, "wrappedValue"):
                        t = x.wrappedValue
                    elif isinstance(x, (int, float)):
                        t = x
                if t is not None:
                    pts.append(list(p0 + d * t))
            return pts if len(pts) == 2 else None
    return None


def to_world(mat, pt, sc):
    np = _np()
    v = np.array([pt[0], pt[1], pt[2] if len(pt) > 2 else 0.0, 1.0])
    w = mat @ v
    return [round(float(w[0]) * sc, 4), round(float(w[1]) * sc, 4), round(float(w[2]) * sc, 4)]


def _a2p(pl):
    np = _np()
    import ifcopenshell.util.placement as P
    if pl is None:
        return np.eye(4)
    return np.array(P.get_axis2placement(pl), dtype=float)


def _a2p2d(pl):
    np = _np()
    M = np.eye(4)
    if pl is None:
        return M
    o = pl.Location.Coordinates
    d = pl.RefDirection.DirectionRatios if getattr(pl, "RefDirection", None) else (1.0, 0.0)
    d = np.array(d[:2], dtype=float)
    n = np.linalg.norm(d)
    d = d / n if n else np.array([1.0, 0.0])
    M[:2, 0] = d
    M[:2, 1] = [-d[1], d[0]]
    M[:2, 3] = o[:2]
    return M


def profile_points(pr):
    """Profile vertices before Position: a rectangle or a closed polygon; None for anything else."""
    if pr.is_a("IfcRectangleProfileDef"):
        return [(sx * pr.XDim, sy * pr.YDim) for sx in (-0.5, 0.5) for sy in (-0.5, 0.5)]
    if pr.is_a("IfcArbitraryClosedProfileDef"):
        pts = curve_points(pr.OuterCurve)
        return [(p[0], p[1]) for p in pts] if pts else None
    return None


def opening_box(op, sc):
    """World box (m) [xmin, ymin, zmin, xmax, ymax, zmax] of an opening from its extrusion; None when it cannot be computed."""
    np = _np()
    import ifcopenshell.util.placement as P
    if not getattr(op, "Representation", None):
        return None
    Mo = np.array(P.get_local_placement(op.ObjectPlacement), dtype=float)
    pts = []
    for rep in op.Representation.Representations:
        for it in rep.Items:
            if not it.is_a("IfcExtrudedAreaSolid"):
                continue
            pr = it.SweptArea
            verts = profile_points(pr)
            if not verts:
                continue
            Mp = _a2p2d(getattr(pr, "Position", None))
            Mi = _a2p(it.Position)
            dv = np.array(it.ExtrudedDirection.DirectionRatios, dtype=float)
            n = np.linalg.norm(dv)
            if n == 0:
                continue
            dv = dv / n * it.Depth
            for (x, y) in verts:
                q = Mp @ np.array([x, y, 0.0, 1.0])
                for k in (0, 1):
                    v = np.array([q[0] + dv[0] * k, q[1] + dv[1] * k, q[2] + dv[2] * k, 1.0])
                    pts.append((Mo @ Mi @ v)[:3] * sc)
    if not pts:
        return None
    a = np.array(pts)
    lo, hi = a.min(0), a.max(0)
    return [round(float(x), 4) for x in (lo[0], lo[1], lo[2], hi[0], hi[1], hi[2])]


def read_layout(m, scale=None):
    np = _np()
    import ifcopenshell.util.element as E
    import ifcopenshell.util.placement as P
    import ifcopenshell.util.unit as U
    sc = scale if scale is not None else float(U.calculate_unit_scale(m))

    grids = []
    for g in m.by_type("IfcGrid"):
        try:
            mat = np.array(P.get_local_placement(g.ObjectPlacement), dtype=float)
        except Exception:
            continue
        seen = set()
        for ax in list(g.UAxes or ()) + list(g.VAxes or ()) + list(getattr(g, "WAxes", None) or ()):
            pts = curve_points(ax.AxisCurve)
            tag = (ax.AxisTag or "").strip()[:20]
            if not pts or len(pts) < 2 or not tag or tag in seen:
                continue
            seen.add(tag)
            a, b = to_world(mat, pts[0], sc), to_world(mat, pts[-1], sc)
            grids.append({"tag": tag, "x0": a[0], "y0": a[1], "x1": b[0], "y1": b[1]})
        if grids:
            break

    elements = {}
    n_axes = n_ops = n_boxes = 0
    for el in m.by_type("IfcElement"):
        if el.is_a("IfcOpeningElement"):
            continue
        rec = {}
        if el.is_a("IfcWall") and getattr(el, "Representation", None):
            try:
                mat = np.array(P.get_local_placement(el.ObjectPlacement), dtype=float)
                for rep in el.Representation.Representations:
                    if rep.RepresentationIdentifier != "Axis":
                        continue
                    for it in rep.Items:
                        pts = curve_points(it)
                        if pts and len(pts) >= 2:
                            a, b = to_world(mat, pts[0], sc), to_world(mat, pts[-1], sc)
                            rec["axis"] = [a[0], a[1], b[0], b[1], round(math.dist(a[:2], b[:2]), 4)]
                            n_axes += 1
                            break
                    if "axis" in rec:
                        break
            except Exception:
                pass
        ops = []
        for rel in (getattr(el, "HasOpenings", None) or ())[:MAX_OPENINGS_PER_ELEMENT]:
            op = rel.RelatedOpeningElement
            fill = None
            for rf in (getattr(op, "HasFillings", None) or ()):
                fill = rf.RelatedBuildingElement
            o = {"g": op.GlobalId}
            if fill is not None and (fill.is_a("IfcDoor") or fill.is_a("IfcWindow")):
                try:
                    t = E.get_type(fill)
                    ty = t.Name if t is not None else None
                except Exception:
                    ty = None
                o.update({"k": "door" if fill.is_a("IfcDoor") else "win", "w": round((getattr(fill, "OverallWidth", None) or 0) * sc, 3),
                          "h": round((getattr(fill, "OverallHeight", None) or 0) * sc, 3), "t": (ty or fill.Name or "")[:120], "fg": fill.GlobalId})
            else:
                o["k"] = "hole"
            try:
                b = opening_box(op, sc)
            except Exception:
                b = None
            if b:
                o["b"] = b
                n_boxes += 1
            ops.append(o)
            n_ops += 1
        if ops:
            rec["ops"] = ops
        if rec:
            elements[el.GlobalId] = rec
    return {"protocol": PROTOCOL, "grids": grids, "elements": elements,
            "counts": {"grids": len(grids), "wall_axes": n_axes, "openings": n_ops, "openings_box": n_boxes}}


def write(layout, path):
    tmp = path + ".part"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(layout, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.stderr.write("usage: python -I ifc_layout.py <file.ifc> <out.json>\n")
        sys.exit(64)
    import time
    import ifcopenshell
    t0 = time.time()
    lt = read_layout(ifcopenshell.open(sys.argv[1]))
    write(lt, sys.argv[2])
    sys.stdout.write(json.dumps({"done": {"ok": True, **lt["counts"], "sec_total": round(time.time() - t0, 1)}}) + "\n")
