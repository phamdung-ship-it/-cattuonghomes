# -*- coding: utf-8 -*-
"""Run: .venv/bin/python -m unittest test_cad  (the customer files are read by path when present, skipped otherwise)."""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import dwg_to_dxf as D  # noqa: E402
import read_dxf as R  # noqa: E402
import read_ifc as I  # noqa: E402

DATA = os.path.expanduser("~/Activelink/_ref/khoi-home-data/kho-tep-bim/kho-tep/2026")
KC_IFC = os.path.join(DATA, "f6609e72c448917103868ce91faed32febfcce5054f2cbe93d804a263384dc22.ifc")
DXF = os.path.join(DATA, "bd93f17a080d661ee11dfd8e6db29e32aee19b191bf58358d0a567be8f50e1a0.dxf")


def dxf(*pairs):
    return "".join("%s\n%s\n" % p for p in pairs)


SMALL = dxf(("0", "SECTION"), ("2", "HEADER"), ("9", "$ACADVER"), ("1", "AC1015"), ("9", "$DWGCODEPAGE"), ("3", "ANSI_1252"),
            ("9", "$INSUNITS"), ("70", "4"), ("0", "ENDSEC"),
            ("0", "SECTION"), ("2", "TABLES"), ("0", "TABLE"), ("2", "LAYER"), ("70", "2"),
            ("0", "LAYER"), ("2", "A-WALL"), ("70", "0"), ("62", "-1"), ("0", "LAYER"), ("2", "A-DOOR"), ("70", "1"), ("62", "-3"),
            ("0", "ENDTAB"), ("0", "TABLE"), ("2", "STYLE"), ("0", "STYLE"), ("2", "VN"), ("3", ".VnTime.ttf"), ("0", "ENDTAB"), ("0", "ENDSEC"),
            ("0", "SECTION"), ("2", "ENTITIES"), ("0", "LINE"), ("8", "A-WALL"), ("10", "0"), ("20", "0"), ("11", "1"), ("21", "1"),
            ("0", "TEXT"), ("8", "A-DOOR"), ("7", "VN"), ("1", "MÆT B»NG"), ("0", "ENDSEC"), ("0", "EOF"))


class Recode(unittest.TestCase):
    def test_tcvn3(self):
        self.assertEqual(D.recode("MÆT B»NG TÇNG 1", "TCVN3_UPPER"), "MẶT BẰNG TẦNG 1")
        self.assertEqual(D.recode("t§ng", "TCVN3"), "tĐng")

    def test_vni(self):
        self.assertEqual(D.recode("Ma\u00ebt ba\u00e8ng", "VNI"), "Mặt bằng")

    def test_font_code(self):
        self.assertEqual(D.font_code(".VnTimeH.ttf"), "TCVN3_UPPER")
        self.assertEqual(D.font_code("VNI-Times"), "VNI")
        self.assertIsNone(D.font_code("arial.ttf"))

    def test_mtext_keeps_codes(self):
        text, n = D.recode_mtext("\\H2.5;{\\f.VnTime|b0;t§ng}\\P", None)
        self.assertEqual(text, "\\H2.5;{\\fArial|b0;tĐng}\\P")
        self.assertEqual(n, 1)

    def test_dwg_layers(self):
        m = D.read_dwg_layers("f+ \tA-WALL\n - \tA-DOOR\nbad")
        self.assertEqual(m, {"A-WALL": {"on": True, "frozen": True}, "A-DOOR": {"on": False, "frozen": False}})


class Normalise(unittest.TestCase):
    def run_on(self, text, layers=None):
        with tempfile.TemporaryDirectory() as d:
            src, out = os.path.join(d, "a.dxf"), os.path.join(d, "b.dxf")
            with open(src, "w", encoding="cp1252", newline="") as f:
                f.write(text.replace("\n", "\r\n"))
            info = D.normalise_dxf(src, out, layers)
            with open(out, encoding="utf-8") as f:
                return info, f.read()

    def test_all_layers_off_are_switched_on(self):
        info, out = self.run_on(SMALL)
        self.assertEqual([(l["name"], l["visible"], l["frozen"]) for l in info["layers"]], [("A-WALL", True, False), ("A-DOOR", True, True)])
        self.assertEqual(info["n_layers_fixed"], 2)
        self.assertTrue(info["warnings"][0].startswith("Mọi lớp (2)"))
        self.assertIn("MẶT BẰNG", out.upper())
        self.assertIn("arial.ttf", out)
        self.assertNotIn("\r", out)
        self.assertEqual(info["units"]["meters_per_unit"], 0.001)
        self.assertEqual(info["layers"][0]["entity_count"], 1)

    def test_dwg_layer_table_wins(self):
        info, _ = self.run_on(SMALL, {"A-WALL": {"on": True, "frozen": False}, "A-DOOR": {"on": False, "frozen": False}})
        self.assertEqual([l["visible"] for l in info["layers"]], [True, False])
        self.assertEqual(info["warnings"], [])

    def test_rejects(self):
        with self.assertRaises(D.NormaliseError) as e:
            self.run_on(SMALL.replace("0\nEOF\n", ""))
        self.assertEqual(e.exception.code, "BAD_FILE")
        with self.assertRaises(D.NormaliseError) as e:
            self.run_on(SMALL.replace("x\n", "x\n").replace("0\nLINE\n", "zz\nLINE\n"))
        self.assertEqual(e.exception.code, "BAD_FILE")


class Helpers(unittest.TestCase):
    def test_split_name(self):
        self.assertEqual(I.split_name("VTK_Cot_BT:C1 300x300:123456"), ("VTK_Cot_BT", "C1 300x300", "123456"))
        self.assertEqual(I.split_name("Basic Wall:220"), ("", "Basic Wall", "220"))
        self.assertEqual(I.split_name("Plain"), ("", "Plain", ""))

    def test_trim_psets_drops_people_and_size(self):
        ps, cut, dropped = I.trim_psets({"A": {"id": 1, "Author": "X", "Mark": "M1"}, "B": {"Big": "y" * 400}}, 100)
        self.assertEqual(ps, {"A": {"Mark": "M1"}})
        self.assertTrue(cut)
        self.assertEqual(dropped, 1)

    def test_opening_size(self):
        ob = R.DEFAULTS["opening_block"]
        self.assertEqual(R.opening_size("CS_01", "1200x1500x900", ob), (1.2, 1.5, 0.9, "WINDOW"))
        self.assertEqual(R.opening_size("D_01", "900x2200", ob), (0.9, 2.2, 0.0, "DOOR"))
        self.assertIsNone(R.opening_size("D_01", "no size", ob))

    def test_levels_regex(self):
        self.assertTrue(R.LEVEL.match("+3.300"))
        self.assertTrue(R.LEVEL.match("±0.000"))
        self.assertFalse(R.LEVEL.match("3300"))


def run_child(script, req):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(req, f)
    try:
        p = subprocess.run([sys.executable, "-I", os.path.join(HERE, script), "--request", f.name], capture_output=True, text=True, timeout=1800)
    finally:
        os.remove(f.name)
    return p, [json.loads(l) for l in p.stdout.splitlines() if l.strip()]


@unittest.skipUnless(os.path.exists(KC_IFC), "customer IFC not on this machine")
class KcIfc(unittest.TestCase):
    def test_reads_like_the_customer(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "kc.ndjson")
            p, lines = run_child("read_ifc.py", {"protocol": 1, "ifc_path": KC_IFC, "out_path": out, "threads": 4})
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(lines[-1]["done"]["n_elements"], 3772)  # customer read MH-CTS-0001-D01
            vol = {}
            with open(out, encoding="utf-8") as f:
                meta = json.loads(f.readline())["meta"]
                for line in f:
                    o = json.loads(line)
                    if "cls" in o and o["geom"] and o["geom"]["valid"]:
                        vol[o["cls"]] = vol.get(o["cls"], 0) + o["geom"]["volume_m3"]
            self.assertEqual((meta["n_geom"], len(meta["storeys"])), (3770, 13))
            self.assertAlmostEqual(vol["IfcSlab"], 4115.022, places=2)
            self.assertAlmostEqual(vol["IfcColumn"], 576.867, places=2)
            self.assertTrue(os.path.exists(os.path.join(d, "kc.layout.json")))


@unittest.skipUnless(os.path.exists(DXF), "customer DXF not on this machine")
class CustomerDxf(unittest.TestCase):
    def test_normalise_and_read(self):
        with tempfile.TemporaryDirectory() as d:
            info = D.normalise_dxf(DXF, os.path.join(d, "n.dxf"))
            self.assertGreater(info["n_entities"], 0)
            p, lines = run_child("read_dxf.py", {"protocol": 1, "out_path": os.path.join(d, "o.json"), "sheets": [{"sheet_no": 1, "path": DXF, "kind": "OTHER"}]})
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertTrue(lines[-1]["done"]["ok"])


if __name__ == "__main__":
    unittest.main()
