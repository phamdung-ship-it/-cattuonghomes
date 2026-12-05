# -*- coding: utf-8 -*-
"""IFC -> NDJSON quantity reader, ported from the Khối's app (backend/bim/doc_ifc.py, reader 1.0).

Run:  python -I read_ifc.py --request <request.json>
No database, no network; writes only out_path and the layout file next to it.

Request: {"protocol": 1, "ifc_path": "...", "out_path": "....ndjson", "threads": 4, "time_limit_s": 1800,
          "max_elements": 300000, "max_pset_bytes": 65536, "progress_every": 500, "openings": true, "layout": true,
          "geom_lib": "hybrid-cgal-simple-opencascade"}

Stdout, one JSON per line, at most about one per second:
  {"progress": {"stage": "OPEN|READ|GEOMETRY|WRITE", "done": n, "total": N, "elapsed_s": x}}
  {"done": {"ok": true, "n_elements", "n_geom", "n_geom_fail", "sec_total"}}  or  {"error": {"code", "message"}} (exit 2)
  Error codes: BAD_REQUEST, TOOL_MISSING, BAD_FILE, UNSUPPORTED_SCHEMA, TOO_MANY_ELEMENTS, TIMEOUT, OUT_OF_MEMORY.

Output NDJSON (units m, m², m³):
  line 1  {"meta": {protocol, tool, file, schema, mvd, exporter, unit_scale_to_m, length_unit, threads, n_elements, n_geom_input,
           n_geom, n_geom_fail, n_geom_invalid, n_with_qto, n_closed, n_aggregate, n_personal_dropped, sec_open, sec_read,
           sec_geom, storeys: [{no, guid, name, elev_m}], storey_counts: {"<no>": n}, coords, geom_lib,
           frame: {xmin, ymin, xmax, ymax} | null, layout: {grids, wall_axes, openings, openings_box} | null}}
  per element  {guid, step_id, cls, name, family, type, eid, storey_no, parent_step_id, n_parts, has_rep, n_openings,
           openings_area_m2, materials: [{name, thk_mm?}], main_material, main_thickness_mm, psets, psets_truncated, qto,
           geom: {volume_m3, area_m2, top_area_m2, bottom_area_m2, side_area_m2, len_xy_m, dx, dy, dz, xmin, ymin, xmax,
           ymax, zmin, zmax, valid} | null, src: "qto"|"geom"|null, closed, geom_error, outside_frame}
  last    {"end": {"n": N}}
Layout file `<out without .ndjson>.layout.json`: see ifc_layout.py.
"""
import json
import os
import re
import sys
import time

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    except Exception:
        pass

TOOL = "reader 1.0"
SKIP = ("IfcOpeningElement", "IfcAnnotation", "IfcGrid", "IfcDistributionPort", "IfcVirtualElement")
# Closed blocks are counted only; their volumes and areas are never used.
CLOSED = ("IfcDoor", "IfcWindow", "IfcFurnishingElement", "IfcFlowTerminal", "IfcFlowFitting", "IfcDistributionControlElement", "IfcFlowController")
SCHEMAS = ("IFC2X3", "IFC4", "IFC4X3")
PERSONAL = re.compile(r"(author|designer|drawn|checked|approved|owner|e-?mail|phone|person|creator|signed|nguoi|ho_?ten|ky_?ten|dien_?thoai|sdt)", re.I)


class ReadError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=True) + "\n")
    sys.stdout.flush()


class Progress:
    def __init__(self, t0):
        self.t0 = t0
        self.last = 0.0

    def send(self, stage, done=None, total=None, force=False):
        now = time.time()
        if not force and now - self.last < 1.0:
            return
        self.last = now
        emit({"progress": {"stage": stage, "done": done, "total": total, "elapsed_s": round(now - self.t0, 1)}})


def split_name(name):
    """Revit "Family:Type:Id" -> (family, type, id)."""
    p = (name or "").split(":")
    if len(p) >= 3 and p[-1].isdigit():
        return p[0], ":".join(p[1:-1]), p[-1]
    if len(p) == 2 and p[-1].isdigit():
        return "", p[0], p[-1]
    return "", name or "", ""


def clean(v):
    if isinstance(v, (int, float, str, bool)) or v is None:
        if isinstance(v, float) and (v != v or v in (float("inf"), float("-inf"))):
            return None
        return v
    return str(v)


def materials_of(el, scale, E):
    """-> ([{name, thk_mm}], main material, main thickness mm)."""
    try:
        mt = E.get_material(el, should_skip_usage=True)
    except Exception:
        mt = None
    ds = []
    if mt is None:
        return ds, None, None
    if mt.is_a("IfcMaterialLayerSet"):
        for l in mt.MaterialLayers:
            ds.append({"name": l.Material.Name if l.Material else None, "thk_mm": round((l.LayerThickness or 0) * scale * 1000, 3)})
    elif mt.is_a("IfcMaterial"):
        ds.append({"name": mt.Name})
    elif mt.is_a("IfcMaterialList"):
        ds = [{"name": x.Name} for x in mt.Materials]
    elif mt.is_a("IfcMaterialConstituentSet"):
        ds = [{"name": (c.Material.Name if c.Material else None)} for c in (mt.MaterialConstituents or [])]
    if not ds:
        return ds, None, None
    thick = [x for x in ds if x.get("thk_mm")]
    main = max(thick, key=lambda x: x["thk_mm"]) if thick else ds[0]
    return ds, main.get("name"), main.get("thk_mm")


def trim_psets(ps, limit):
    """Drops personal properties; keeps the total under `limit` bytes, largest set first. -> (psets, truncated, dropped)."""
    out, dropped = {}, 0
    for k, d in ps.items():
        dd = {}
        for a, b in d.items():
            if a == "id":
                continue
            if PERSONAL.search(str(a)):
                dropped += 1
                continue
            v = clean(b)
            if isinstance(v, str) and len(v) > 500:
                v = v[:500]
            dd[a] = v
        out[k] = dd
    truncated = False
    while len(json.dumps(out, ensure_ascii=False).encode("utf-8")) > limit and out:
        big = max(out, key=lambda k: len(json.dumps(out[k], ensure_ascii=False)))
        del out[big]
        truncated = True
    return out, truncated, dropped


def facing_areas(w, faces):
    """Real area by face direction on world vertices: (up, down, vertical or steeper than 45°) — formwork needs these."""
    import numpy as np
    tri = w[faces]
    c = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    a2 = np.linalg.norm(c, axis=1)
    nz = np.zeros(len(a2))
    ok = a2 > 1e-12
    nz[ok] = c[ok, 2] / a2[ok]
    half = 0.5 * a2
    return float(half[nz > 0.7171].sum()), float(half[nz < -0.7171].sum()), float(half[np.abs(nz) <= 0.7171].sum())


def building_frame(rows):
    """XY box of the valid IfcColumns (needs at least 4). -> (xmin, ymin, xmax, ymax) or None."""
    cols = [r["geom"] for r in rows.values() if r["cls"] == "IfcColumn" and r["geom"] and r["geom"].get("valid")]
    if len(cols) < 4:
        return None
    return (min(g["xmin"] for g in cols), min(g["ymin"] for g in cols), max(g["xmax"] for g in cols), max(g["ymax"] for g in cols))


def storey_of(e, E, storey_by_id):
    """Storey holding the element, walking up to the parent for a part. -> storey_no or None."""
    seen = 0
    cur = e
    while cur is not None and seen < 8:
        seen += 1
        try:
            c = E.get_container(cur, should_get_direct=True)
        except TypeError:
            c = E.get_container(cur)
        except Exception:
            c = None
        if c is not None and c.is_a("IfcBuildingStorey"):
            return storey_by_id.get(c.id())
        if c is not None:  # another space (IfcSpace…): take the storey holding it
            try:
                c2 = E.get_container(c)
            except Exception:
                c2 = None
            if c2 is not None and c2.is_a("IfcBuildingStorey"):
                return storey_by_id.get(c2.id())
        dec = getattr(cur, "Decomposes", None) or ()
        cur = dec[0].RelatingObject if dec else None
    return None


def layout_path(out_path):
    return re.sub(r"\.ndjson$", "", out_path) + ".layout.json"


def main(req_path):
    t0 = time.time()
    with open(req_path, "r", encoding="utf-8") as f:
        req = json.load(f)
    if req.get("protocol") != 1:
        raise ReadError("BAD_REQUEST", "Giao thức yêu cầu không được hỗ trợ")
    ifc_path, out_path = req["ifc_path"], req["out_path"]
    threads = max(1, int(req.get("threads", 4)))
    limit_s = float(req.get("time_limit_s", 1800))
    max_el = int(req.get("max_elements", 300000))
    max_pset = int(req.get("max_pset_bytes", 65536))
    every = max(50, int(req.get("progress_every", 500)))
    with_openings = bool(req.get("openings", True))
    geom_lib = str(req.get("geom_lib", "hybrid-cgal-simple-opencascade"))
    pg = Progress(t0)
    pg.send("OPEN", force=True)

    def check_time():
        if time.time() - t0 > limit_s:
            raise ReadError("TIMEOUT", "Đọc quá thời gian cho phép")

    try:
        import numpy as np
        import ifcopenshell
        import ifcopenshell.geom
        import ifcopenshell.util.element as E
        import ifcopenshell.util.shape as S
        import ifcopenshell.util.unit as U
    except ImportError as e:
        raise ReadError("TOOL_MISSING", "Máy chủ chưa cài thư viện đọc IFC (%s)" % e)

    try:
        m = ifcopenshell.open(ifc_path)
    except Exception as e:
        raise ReadError("BAD_FILE", "Tệp IFC hỏng hoặc không đọc được: %s" % str(e)[:200])
    if not any(m.schema.upper().startswith(x) for x in SCHEMAS):
        raise ReadError("UNSUPPORTED_SCHEMA", "Lược đồ IFC %s chưa hỗ trợ" % m.schema)
    try:
        scale = float(U.calculate_unit_scale(m))
    except Exception:
        scale = 1.0
    sec_open = time.time() - t0
    exporter = mvd = None
    try:
        h = m.header
        so = (h.file_name.originating_system or "").strip()
        pre = (h.file_name.preprocessor_version or "").strip()
        exporter = (so + (" " + pre if pre and pre not in so else "")).strip()[:200] or None
        mt = list(getattr(h.file_description, "description", ()) or ())
        mvd = "; ".join(str(x) for x in mt)[:200] or None
    except Exception:
        pass
    unit_name = {0.001: "mm", 0.01: "cm", 1.0: "m"}.get(round(scale, 6), "%gm" % scale)

    storeys = []
    for s in m.by_type("IfcBuildingStorey"):
        el = getattr(s, "Elevation", None)
        storeys.append((round(el * scale, 4) if el is not None else None, s.Name or "", s))
    storeys.sort(key=lambda x: (x[0] is None, x[0] if x[0] is not None else 0, x[1]))
    storey_by_id = {s.id(): i for i, (_, _, s) in enumerate(storeys)}
    storey_meta = [{"no": i, "guid": s.GlobalId, "name": (n or "")[:100], "elev_m": ev} for i, (ev, n, s) in enumerate(storeys)]

    pg.send("READ", 0, None, force=True)
    elems = [e for e in m.by_type("IfcElement") if not any(e.is_a(c) for c in SKIP)]
    if len(elems) > max_el:
        raise ReadError("TOO_MANY_ELEMENTS", "Mô hình quá lớn (%d cấu kiện, tối đa %d)" % (len(elems), max_el))
    rows, geom_input, openings_by_id = {}, [], {}
    opening_ids = {}
    n_dropped = 0
    for i, e in enumerate(elems):
        fam, typ, eid = split_name(e.Name)
        tag_or_eid = getattr(e, "Tag", None) or eid
        ps = E.get_psets(e)
        qto = {k: {a: b for a, b in d.items() if a != "id"} for k, d in ps.items() if "Qto" in k or "BaseQuantities" in k}
        qto = {k: {a: clean(b) for a, b in v.items()} for k, v in qto.items() if any(a != "Reference" for a in v)} or None
        rest = {k: d for k, d in ps.items() if k not in (qto or {})}
        psets, truncated, dropped = trim_psets(rest, max_pset)
        n_dropped += dropped
        mats, main_mat, main_thk = materials_of(e, scale, E)
        dec = getattr(e, "Decomposes", None) or ()
        parent = dec[0].RelatingObject if dec else None
        parts = 0
        for r in (getattr(e, "IsDecomposedBy", None) or ()):
            parts += len(r.RelatedObjects or ())
        ops = [r.RelatedOpeningElement for r in (getattr(e, "HasOpenings", None) or ())]
        has_rep = bool(getattr(e, "Representation", None))
        opening_ids[e.id()] = [x.id() for x in ops]
        rows[e.id()] = {
            "guid": e.GlobalId, "step_id": e.id(), "cls": e.is_a(), "name": (e.Name[:500] if e.Name else None), "family": fam[:200], "type": typ[:200],
            "eid": (str(tag_or_eid)[:30] if tag_or_eid else None),
            "storey_no": storey_of(e, E, storey_by_id),
            "parent_step_id": parent.id() if parent is not None and parent.is_a("IfcElement") else None, "n_parts": parts,
            "has_rep": has_rep, "n_openings": len(ops), "openings_area_m2": None,
            "materials": mats, "main_material": main_mat, "main_thickness_mm": main_thk,
            "psets": psets, "psets_truncated": truncated, "qto": qto, "geom": None, "src": "qto" if qto else None,
            "closed": any(e.is_a(c) for c in CLOSED), "geom_error": None,
        }
        if has_rep:
            geom_input.append(e)
        if with_openings:
            for x in ops:
                if getattr(x, "Representation", None):
                    openings_by_id[x.id()] = x
        if i % every == 0:
            check_time()
            pg.send("READ", i, len(elems))
    sec_read = time.time() - t0 - sec_open
    pg.send("READ", len(elems), len(elems), force=True)

    # Local coordinates + the shape matrix: same volumes and world boxes as "use-world-coords", much faster on broken doors.
    n_geom = n_fail = 0
    opening_vol = {}
    total = len(geom_input)  # progress counts elements; openings only serve the area deduction
    done = 0
    st = ifcopenshell.geom.settings()
    if total + len(openings_by_id):
        it = ifcopenshell.geom.iterator(st, m, threads, include=geom_input + list(openings_by_id.values()), geometry_library=geom_lib)
        if it.initialize():
            while True:
                sh = it.get()
                pid = sh.product.id()
                try:
                    g = sh.geometry
                    if pid in openings_by_id and pid not in rows:
                        opening_vol[pid] = float(S.get_volume(g))
                    else:
                        v = np.array(g.verts).reshape(-1, 3)
                        M = S.get_shape_matrix(sh)
                        w = v @ M[:3, :3].T + M[:3, 3]
                        mn, mx = w.min(0), w.max(0)
                        r = rows[pid]
                        ta, ba, sa = facing_areas(w, np.array(g.faces).reshape(-1, 3))
                        vol = float(S.get_volume(g))
                        bb_vol = float((mx[0] - mn[0]) * (mx[1] - mn[1]) * (mx[2] - mn[2]))
                        r["geom"] = {
                            "volume_m3": round(vol, 6), "area_m2": round(float(S.get_area(g)), 6),
                            "top_area_m2": round(ta, 6), "bottom_area_m2": round(ba, 6), "side_area_m2": round(sa, 6),
                            "len_xy_m": round(float(max(mx[0] - mn[0], mx[1] - mn[1])), 4),
                            "dx": round(float(mx[0] - mn[0]), 4), "dy": round(float(mx[1] - mn[1]), 4), "dz": round(float(mx[2] - mn[2]), 4),
                            "xmin": round(float(mn[0]), 4), "ymin": round(float(mn[1]), 4), "xmax": round(float(mx[0]), 4), "ymax": round(float(mx[1]), 4),
                            "zmin": round(float(mn[2]), 4), "zmax": round(float(mx[2]), 4),
                            # A broken BRep can report a volume larger than its own box (a 775×2000 door came out at 55 m³).
                            "valid": bool(-1e-9 <= vol <= bb_vol * 1.001 + 1e-9)}
                        if r["src"] is None:
                            r["src"] = "geom"
                        n_geom += 1
                except Exception as ex:
                    if pid in rows:
                        rows[pid]["geom_error"] = ("Lỗi hình học: %s" % str(ex))[:200]
                        n_fail += 1
                if pid in rows:
                    done += 1
                if done % every == 0 and pid in rows:
                    check_time()
                    pg.send("GEOMETRY", min(done, total), total)
                if not it.next():
                    break
    for e in geom_input:
        r = rows[e.id()]
        if r["geom"] is None and r["geom_error"] is None:
            r["geom_error"] = "Không dựng được hình học"
            n_fail += 1
    sec_geom = time.time() - t0 - sec_open - sec_read
    pg.send("GEOMETRY", total, total, force=True)

    n_invalid = 0
    for r in rows.values():
        g = r["geom"]
        if g is not None and not g.get("valid", True):
            n_invalid += 1
            r["geom_error"] = "Hình học không hợp lệ (thể tích lớn hơn hộp bao) — chỉ dùng số lượng và kích thước hộp bao"
    # Elements whose box centre lies outside the column frame (+0.5 m) are tanks, septic pits and the like.
    frame = building_frame(rows)
    for r in rows.values():
        g = r["geom"]
        if frame is None or g is None:
            r["outside_frame"] = None
            continue
        cx, cy = (g["xmin"] + g["xmax"]) / 2.0, (g["ymin"] + g["ymax"]) / 2.0
        r["outside_frame"] = bool(cx < frame[0] - 0.5 or cx > frame[2] + 0.5 or cy < frame[1] - 0.5 or cy > frame[3] + 0.5)

    # Opening area is an estimate: Σ opening volume ÷ main thickness.
    for sid, r in rows.items():
        ids = opening_ids[sid]
        thk = (r["main_thickness_mm"] or 0) / 1000.0
        if ids and thk > 0:
            tv = sum(opening_vol.get(i, 0.0) for i in ids)
            if tv > 0:
                r["openings_area_m2"] = round(tv / thk, 4)

    # A failure here never fails the read: the explanation then falls back to bounding boxes.
    layout_counts = None
    if bool(req.get("layout", True)):
        try:
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
            import ifc_layout
            lt = ifc_layout.read_layout(m, scale)
            ifc_layout.write(lt, layout_path(out_path))
            layout_counts = lt.get("counts")
        except Exception as ex:
            sys.stderr.write("read_ifc: layout failed %r\n" % (ex,))

    pg.send("WRITE", 0, len(rows), force=True)
    tmp = out_path + ".part"
    counts_by_storey = {}
    for r in rows.values():
        if r["storey_no"] is not None:
            counts_by_storey[r["storey_no"]] = counts_by_storey.get(r["storey_no"], 0) + 1
    meta = {"protocol": 1, "tool": "ifcopenshell %s; %s" % (getattr(ifcopenshell, "version", "?"), TOOL), "file": os.path.basename(ifc_path),
            "schema": m.schema, "mvd": mvd, "exporter": exporter, "unit_scale_to_m": scale, "length_unit": unit_name, "threads": threads,
            "n_elements": len(rows), "n_geom_input": len(geom_input), "n_geom": n_geom, "n_geom_fail": n_fail, "n_geom_invalid": n_invalid,
            "n_with_qto": sum(1 for r in rows.values() if r["qto"]), "n_closed": sum(1 for r in rows.values() if r["closed"]),
            "n_aggregate": sum(1 for r in rows.values() if r["n_parts"] > 0), "n_personal_dropped": n_dropped,
            "sec_open": round(sec_open, 1), "sec_read": round(sec_read, 1), "sec_geom": round(sec_geom, 1),
            "storeys": storey_meta, "storey_counts": {str(k): v for k, v in counts_by_storey.items()}, "coords": "local+matrix", "geom_lib": geom_lib,
            "frame": ({"xmin": frame[0], "ymin": frame[1], "xmax": frame[2], "ymax": frame[3]} if frame else None), "layout": layout_counts}
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps({"meta": meta}, ensure_ascii=False) + "\n")
        for r in rows.values():
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.write(json.dumps({"end": {"n": len(rows)}}) + "\n")
    os.replace(tmp, out_path)
    emit({"done": {"ok": True, "n_elements": len(rows), "n_geom": n_geom, "n_geom_fail": n_fail, "sec_total": round(time.time() - t0, 1)}})


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] != "--request":
        sys.stderr.write("usage: python -I read_ifc.py --request <request.json>\n")
        sys.exit(64)
    try:
        main(sys.argv[2])
    except ReadError as l:
        emit({"error": {"code": l.code, "message": l.message}})
        sys.exit(2)
    except MemoryError:
        emit({"error": {"code": "OUT_OF_MEMORY", "message": "Hết bộ nhớ khi đọc mô hình"}})
        sys.exit(2)
    except Exception as ex:  # never leak paths or traces to the caller
        emit({"error": {"code": "BAD_FILE", "message": "Không đọc được mô hình (%s)" % type(ex).__name__}})
        sys.stderr.write("read_ifc: %r\n" % (ex,))
        sys.exit(2)
