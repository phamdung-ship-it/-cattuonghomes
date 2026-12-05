# -*- coding: utf-8 -*-
"""DWG / DXF → normalised UTF-8 DXF for the web drawing viewer, ported from the Khối's app (xem2d/lib/{chuyen,chuan-hoa,ma-chu-viet}.ts).

DWG goes through LibreDWG `dwg2dxf -v0 -y -o out.dxf in.dwg`, then `dwglayers -f` for the real layer flags. Normalising streams the
DXF line by line (never the whole file in memory):
  - encoding: DXF ≥ AC1021 is UTF-8; older files follow $DWGCODEPAGE (ANSI_1258 Vietnamese, ANSI_1252…). Output is always UTF-8, "\n", no BOM;
  - layer on/off: dwg2dxf 0.13.4 writes the colour sign inverted (an on layer comes out off). With the layer table of the DWG itself the
    sign is set from it; without one, when every layer is off, all are switched on with a warning;
  - old Vietnamese fonts: styles on `.Vn*` (TCVN3) or `VNI-*` fonts are switched to Arial and their texts recoded to Unicode;
    Revit MTEXT labels without \\P get width 0 so the viewer does not wrap them;
  - counts: version, units, extents, layers (colour, visible, frozen, entities), blocks, layouts, entity types, warnings;
  - rejects binary DXF (BINARY_DXF), missing EOF or broken pairs (BAD_FILE), no entities (EMPTY).

Run:  python -I dwg_to_dxf.py --request <request.json>
  Request: {"protocol": 1, "in_path": "...", "out_path": "...dxf", "info_path": "...json", "format": "dwg|dxf", "time_limit_s": 600}
  Stdout: {"progress": {"stage": "DWG2DXF|LAYERS|NORMALISE", "done": pct, "total": 100, "elapsed_s"}} lines;
          last {"done": {"ok": true, ...info counts}} or {"error": {"code", "message"}} (exit 2).
  info_path: {dxf_version, units: {code, label, meters_per_unit, is_assumed}, extents: {min_x, min_y, max_x, max_y} | null,
              layers: [{name, color, visible, frozen, entity_count}], layouts, entity_types, n_entities, n_blocks, n_layers_fixed,
              n_styles_fixed, n_texts_tcvn3, n_texts_vni, n_mtext_unwrapped, warnings, encoding_in, bytes_out, converter_version}
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    except Exception:
        pass


class NormaliseError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


# ---- old Vietnamese encodings (ma-chu-viet.ts)

def font_code(name):
    """'TCVN3' | 'TCVN3_UPPER' | 'VNI' | None for a font file or family name."""
    t = re.sub(r"\.(ttf|otf|shx)$", "", str(name or "").strip(), flags=re.I)
    if re.match(r"^\.vn", t, re.I):
        return "TCVN3_UPPER" if re.search(r"h$", t, re.I) else "TCVN3"
    if re.match(r"^vni[-_ ]", t, re.I):
        return "VNI"
    return None


TCVN3 = {
    0xb8: "á", 0xb5: "à", 0xb6: "ả", 0xb7: "ã", 0xb9: "ạ",
    0xa8: "ă", 0xbe: "ắ", 0xbb: "ằ", 0xbc: "ẳ", 0xbd: "ẵ", 0xc6: "ặ",
    0xa9: "â", 0xca: "ấ", 0xc7: "ầ", 0xc8: "ẩ", 0xc9: "ẫ", 0xcb: "ậ",
    0xae: "đ",
    0xd0: "é", 0xcc: "è", 0xce: "ẻ", 0xcf: "ẽ", 0xd1: "ẹ",
    0xaa: "ê", 0xd5: "ế", 0xd2: "ề", 0xd3: "ể", 0xd4: "ễ", 0xd6: "ệ",
    0xdd: "í", 0xd7: "ì", 0xd8: "ỉ", 0xdc: "ĩ", 0xde: "ị",
    0xe3: "ó", 0xdf: "ò", 0xe1: "ỏ", 0xe2: "õ", 0xe4: "ọ",
    0xab: "ô", 0xe8: "ố", 0xe5: "ồ", 0xe6: "ổ", 0xe7: "ỗ", 0xe9: "ộ",
    0xac: "ơ", 0xed: "ớ", 0xea: "ờ", 0xeb: "ở", 0xec: "ỡ", 0xee: "ợ",
    0xf3: "ú", 0xef: "ù", 0xf1: "ủ", 0xf2: "ũ", 0xf4: "ụ",
    0xad: "ư", 0xf8: "ứ", 0xf5: "ừ", 0xf6: "ử", 0xf7: "ữ", 0xf9: "ự",
    0xfd: "ý", 0xfa: "ỳ", 0xfb: "ỷ", 0xfc: "ỹ", 0xfe: "ỵ",
    0xa1: "Ă", 0xa2: "Â", 0xa3: "Ê", 0xa4: "Ô", 0xa5: "Ơ", 0xa6: "Ư", 0xa7: "Đ",
}

# A DXF read as cp1252 turns bytes 0x80–0x9F into "€", "‚"…; map them back to the raw byte.
CP1252_BACK = {}
for _b in range(0x80, 0xA0):
    try:
        CP1252_BACK[bytes([_b]).decode("cp1252")] = _b
    except UnicodeDecodeError:
        pass


def byte_of(ch):
    c = ord(ch)
    return c if c <= 0xFF else CP1252_BACK.get(ch)


def tcvn3_to_unicode(s, upper):
    out = []
    for ch in s:
        b = byte_of(ch)
        out.append(TCVN3.get(b, ch) if b is not None and b >= 0x80 else ch)
    r = "".join(out)
    return r.upper() if upper else r


_D = {"acute": "\u0301", "grave": "\u0300", "hook": "\u0309", "tilde": "\u0303", "dot": "\u0323", "circ": "\u0302", "breve": "\u0306"}
VNI_MARKS = {
    "ù": _D["acute"], "ø": _D["grave"], "û": _D["hook"], "õ": _D["tilde"], "ï": _D["dot"],
    "â": _D["circ"], "á": _D["circ"] + _D["acute"], "à": _D["circ"] + _D["grave"], "å": _D["circ"] + _D["hook"], "ã": _D["circ"] + _D["tilde"], "ä": _D["circ"] + _D["dot"],
    "ê": _D["breve"], "é": _D["breve"] + _D["acute"], "è": _D["breve"] + _D["grave"], "ú": _D["breve"] + _D["hook"], "ü": _D["breve"] + _D["tilde"], "ë": _D["breve"] + _D["dot"],
    "Ù": _D["acute"], "Ø": _D["grave"], "Û": _D["hook"], "Õ": _D["tilde"], "Ï": _D["dot"],
    "Â": _D["circ"], "Á": _D["circ"] + _D["acute"], "À": _D["circ"] + _D["grave"], "Å": _D["circ"] + _D["hook"], "Ã": _D["circ"] + _D["tilde"], "Ä": _D["circ"] + _D["dot"],
    "Ê": _D["breve"], "É": _D["breve"] + _D["acute"], "È": _D["breve"] + _D["grave"], "Ú": _D["breve"] + _D["hook"], "Ü": _D["breve"] + _D["tilde"], "Ë": _D["breve"] + _D["dot"],
}
VNI_LETTERS = {
    "ô": "ơ", "ö": "ư", "ñ": "đ", "í": "í", "ì": "ì", "æ": "ỉ", "ó": "ĩ", "ò": "ị", "î": "ỵ",
    "Ô": "Ơ", "Ö": "Ư", "Ñ": "Đ", "Í": "Í", "Ì": "Ì", "Æ": "Ỉ", "Ó": "Ĩ", "Ò": "Ị", "Î": "Ỵ",
}
_VOWEL_END = re.compile(r"[aeiouyAEIOUYơưƠƯ][\u0300-\u036f]*$")


def vni_to_unicode(s):
    r = ""
    for ch in s:
        if ch in VNI_MARKS and r and _VOWEL_END.search(r):
            r += VNI_MARKS[ch]
        elif ch in VNI_LETTERS:
            r += VNI_LETTERS[ch]
        else:
            r += ch
    return unicodedata.normalize("NFC", r)


def recode(s, code):
    if not code or s == "":
        return s
    # \U+00XX escapes (≤ FF) are bytes of the old code page written escaped: bring them back first
    t = re.sub(r"\\U\+([0-9A-Fa-f]{4})", lambda m: chr(int(m.group(1), 16)) if int(m.group(1), 16) <= 0xFF else m.group(0), s)
    if code == "VNI":
        return vni_to_unicode(t)
    return tcvn3_to_unicode(t, code == "TCVN3_UPPER")


def needs_recode(s, code):
    if not code:
        return False
    if code == "TCVN3_UPPER" and re.search(r"[a-z]", s):
        return True
    for ch in s:
        b = byte_of(ch)
        if b is not None and b >= 0x80:
            return True
    return bool(re.search(r"\\U\+00[89A-Fa-f][0-9A-Fa-f]", s))


def recode_mtext(s, base):
    """Recodes only the text runs of MTEXT content, not its codes (\\P, \\H…;); a \\f / \\F font switch inside {…} changes the code page
    and the old font name becomes Arial. -> (text, runs recoded)."""
    out = []
    run = []
    code = base
    stack = []
    n = 0

    def flush():
        nonlocal n
        if run:
            t = "".join(run)
            run.clear()
            if needs_recode(t, code):
                out.append(recode(t, code))
                n += 1
            else:
                out.append(t)

    i = 0
    while i < len(s):
        ch = s[i]
        if ch == "{":
            flush(); stack.append(code); out.append(ch); i += 1; continue
        if ch == "}":
            flush(); code = stack.pop() if stack else base; out.append(ch); i += 1; continue
        if ch != "\\" or i + 1 >= len(s):
            run.append(ch); i += 1; continue
        k = s[i + 1]
        if k == "U" and s[i + 2:i + 3] == "+" and re.match(r"^[0-9A-Fa-f]{4}$", s[i + 3:i + 7]):
            run.append(s[i:i + 7]); i += 7; continue
        flush()
        if k in "\\{}PNLlOoKkX~":
            out.append(s[i:i + 2]); i += 2; continue
        if k == "M" and s[i + 2:i + 3] == "+":
            out.append(s[i:i + 8]); i += 8; continue
        end = s.find(";", i + 2)
        piece = s[i:] if end < 0 else s[i:end + 1]
        if k in ("f", "F"):
            body = piece[2:] if end < 0 else piece[2:-1]
            font = body.split("|")[0]
            code = font_code(font)
            out.append(("\\%s%s%s%s" % (k, "Arial" if k == "f" else "arial.ttf", body[len(font):], "" if end < 0 else ";")) if code else piece)
        else:
            out.append(piece)
        i += len(piece)
    flush()
    return "".join(out), n


# ---- DXF normaliser (chuan-hoa.ts)

DRAWABLE = {"LINE", "POLYLINE", "LWPOLYLINE", "ARC", "CIRCLE", "ELLIPSE", "POINT", "SPLINE", "INSERT", "TEXT", "MTEXT", "3DFACE", "SOLID", "DIMENSION", "ATTRIB", "HATCH"}
TEXT_TYPES = {"TEXT", "MTEXT", "ATTRIB", "ATTDEF", "DIMENSION"}
NOT_COUNTED = {"VERTEX", "SEQEND", "ATTRIB", "ENDSEC", "ENDBLK", "BLOCK", "EOF", "VIEWPORT"}
NO_WARNING = {"VIEWPORT", "ATTDEF", "VERTEX", "SEQEND", "ENDBLK", "BLOCK", "ENDSEC"}
TYPE_LABEL = {
    "IMAGE": "ảnh chèn", "WIPEOUT": "vùng che nền", "LEADER": "đường dẫn chú thích", "MULTILEADER": "đường dẫn chú thích (MLeader)",
    "MLEADER": "đường dẫn chú thích (MLeader)", "ACAD_TABLE": "bảng", "TOLERANCE": "dung sai hình học", "3DSOLID": "khối 3D", "REGION": "miền",
    "BODY": "khối 3D", "SURFACE": "mặt 3D", "MESH": "lưới 3D", "OLE2FRAME": "đối tượng OLE", "OLEFRAME": "đối tượng OLE", "XLINE": "đường dựng vô hạn",
    "RAY": "tia dựng", "TRACE": "nét dày (TRACE)", "SHAPE": "ký hiệu SHAPE", "ACAD_PROXY_ENTITY": "đối tượng proxy", "MLINE": "đường đa tuyến (MLINE)",
    "UNDERLAY": "bản vẽ nền", "PDFUNDERLAY": "nền PDF", "DWFUNDERLAY": "nền DWF", "DGNUNDERLAY": "nền DGN", "ARC_DIMENSION": "kích thước cung",
    "LARGE_RADIAL_DIMENSION": "kích thước bán kính lớn", "HELIX": "đường xoắn", "POLYFACE": "lưới mặt",
}
CODE_PAGES = {"ANSI_874": "cp874", "ANSI_932": "cp932", "ANSI_936": "gbk", "ANSI_949": "cp949", "ANSI_950": "cp950"}
for _n in range(1250, 1259):
    CODE_PAGES["ANSI_%d" % _n] = "cp%d" % _n


def read_dwg_layers(text):
    """`dwglayers -f` output: 3 flag chars (f frozen | + on / - off | l locked), a tab, the layer name."""
    m = {}
    for line in re.split(r"\r?\n", text):
        if len(line) < 5 or line[3] != "\t" or line[1] not in "+-":
            continue
        m[line[4:]] = {"on": line[1] == "+", "frozen": line[0] == "f"}
    return m


def dxf_encoding(head):
    v = re.search(r"\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})", head)
    v = v.group(1) if v else None
    cp = re.search(r"\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*([A-Za-z0-9_]+)", head)
    cp = cp.group(1).upper() if cp else None
    if v and v >= "AC1021":
        return "utf-8", v
    return CODE_PAGES.get(cp or "", "cp1252"), v


def to_num(s):
    try:
        n = float(str(s if s is not None else "").strip())
    except ValueError:
        return None
    return n if n == n and abs(n) != float("inf") else None


UNITS = {
    1: ("inch", 0.0254), 2: ("foot", 0.3048), 3: ("dặm", 1609.344), 4: ("mm", 0.001), 5: ("cm", 0.01), 6: ("m", 1), 7: ("km", 1000),
    8: ("microinch", 2.54e-8), 9: ("mil", 2.54e-5), 10: ("yard", 0.9144), 11: ("ångström", 1e-10), 12: ("nm", 1e-9), 13: ("µm", 1e-6),
    14: ("dm", 0.1), 15: ("dam", 10), 16: ("hm", 100), 17: ("Gm", 1e9), 18: ("đơn vị thiên văn", 1.495978707e11), 19: ("năm ánh sáng", 9.4607e15),
    20: ("parsec", 3.0857e16), 21: ("foot (khảo sát Mỹ)", 0.3048006096), 22: ("inch (khảo sát Mỹ)", 0.0254000508),
    23: ("yard (khảo sát Mỹ)", 0.9144018288), 24: ("dặm (khảo sát Mỹ)", 1609.3472187),
}


def units_of(code):
    """$INSUNITS → label and metres per unit; 0 or missing is taken as mm (Vietnamese building drawings)."""
    x = UNITS.get(code) if code is not None else None
    if not x:
        return {"code": code, "label": "mm (giả định — bản vẽ không ghi đơn vị)", "meters_per_unit": 0.001, "is_assumed": True}
    return {"code": code, "label": x[0], "meters_per_unit": x[1], "is_assumed": False}


class Normaliser:
    def __init__(self, out, dwg_layers):
        self.out = out
        self.dwg_layers = dwg_layers
        self.section = ""
        self.want_section_name = False
        self.header_var = ""
        self.header = {}
        self.ext = {}
        self.table = ""
        self.want_table_name = False
        self.layer_records = []
        self.layer_record = None
        self.layer_head = None
        self.entity_types = {}
        self.block_types = {}
        self.by_layer = {}
        self.n_entities = 0
        self.n_blocks = 0
        self.current = None
        self.layer_seen = False
        self.layouts = []
        self.in_layout = False
        self.layout_sub = False
        self.eof = False
        self.n_pairs = 0
        self.record_type = ""
        self.dimstyle_name = ""
        self.style_code = {}
        self.style_by_handle = {}
        self.dim_style = {}
        self.n_styles_fixed = 0
        self.n_tcvn3 = 0
        self.n_vni = 0
        self.n_mtext = 0
        self.buffered = None
        self.layers = []
        self.n_fixed = 0
        self.all_on = False
        self.bytes_out = 0

    def write(self, c):
        s = "%s\n%s\n" % (c[1], c[2])
        self.bytes_out += len(s.encode("utf-8"))
        self.out.write(s)

    def convert_record(self, r):
        kind = r[0][2]
        if kind == "STYLE":
            name = next((x[2].strip() for x in r if x[0] == "2"), "")
            handle = next((x[2].strip() for x in r if x[0] == "5"), None)
            i3 = next((i for i, x in enumerate(r) if x[0] == "3"), -1)
            i_acad = next((i for i, x in enumerate(r) if x[0] == "1001" and x[2].strip() == "ACAD"), -1)
            i1000 = next((i for i, x in enumerate(r) if i > i_acad and x[0] == "1000"), -1) if i_acad >= 0 else -1
            code = font_code(r[i3][2] if i3 >= 0 else None) or font_code(r[i1000][2] if i1000 >= 0 else None)
            self.style_code[name.upper()] = code
            if handle:
                self.style_by_handle[handle] = name
            if code:
                self.n_styles_fixed += 1
                if i3 >= 0:
                    r[i3] = (r[i3][0], r[i3][1], "arial.ttf")
                if i1000 >= 0:
                    r[i1000] = (r[i1000][0], r[i1000][1], "Arial")
            return r
        i_sub = next((i for i, x in enumerate(r) if x[0] == "101"), -1)  # embedded objects are left alone
        end = i_sub if i_sub >= 0 else len(r)
        if kind == "DIMENSION":
            ds = next((x[2].strip() for x in r[:end] if x[0] == "3"), "STANDARD")
            style = self.style_by_handle.get(self.dim_style.get(ds.upper(), ""), "STANDARD")
        else:
            style = next((x[2].strip() for x in r[:end] if x[0] == "7"), "STANDARD")
        code = self.style_code.get(style.upper())

        def count(c):
            if c == "VNI":
                self.n_vni += 1
            else:
                self.n_tcvn3 += 1

        if kind == "MTEXT":
            pos = [i for i, x in enumerate(r) if i < end and x[0] in ("3", "1")]
            orig = "".join(r[i][2] for i in pos)
            text, n = recode_mtext(orig, code)
            new = r
            if text != orig and pos:
                if n > 0:
                    count(code or "TCVN3")
                parts = [("3", "  3", text[k:k + 250]) for k in range(0, max(len(text), 1), 250)]
                parts[-1] = ("1", "  1", parts[-1][2])
                drop = set(pos)
                new = []
                for i, x in enumerate(r):
                    if i == pos[0]:
                        new.extend(parts)
                    if i not in drop:
                        new.append(x)
            # A Revit label exported as several tight MTEXT boxes gets wrapped by the viewer: no \P → box width 0.
            if not re.search(r"(^|[^\\])\\P", text) and any(x[0] == "1001" and x[2].strip() == "REVIT" for x in new):
                i_mt = next((i for i, x in enumerate(new) if x[0] == "100" and x[2].strip() == "AcDbMText"), -1)
                i_e = next((i for i, x in enumerate(new) if x[0] == "101"), -1)
                i41 = next((i for i, x in enumerate(new) if i > i_mt and (i_e < 0 or i < i_e) and x[0] == "41"), -1)
                if i_mt >= 0 and i41 >= 0 and (to_num(new[i41][2]) or 0) != 0:
                    new[i41] = (new[i41][0], new[i41][1], "0.0")
                    self.n_mtext += 1
            return new
        if not code:
            return r
        groups = ("1", "3") if kind == "ATTDEF" else ("1",)
        changed = False
        for i in range(end):
            x = r[i]
            if x[0] in groups and needs_recode(x[2], code):
                r[i] = (x[0], x[1], recode(x[2], code))
                changed = True
        if changed:
            count(code)
        return r

    def pair(self, c):
        if self.buffered is not None:
            if c[0] != "0":
                self.buffered.append(c)
                return
            r, self.buffered = self.buffered, None
            for x in self.convert_record(r):
                self.raw(x)
        if c[0] == "0" and self.layer_head is None and self.layer_record is None:
            if (self.section == "TABLES" and self.table == "STYLE" and c[2] == "STYLE") or (self.section in ("BLOCKS", "ENTITIES") and c[2] in TEXT_TYPES):
                self.buffered = [c]
                return
        self.raw(c)

    def raw(self, c):
        code, _line, value = c
        self.n_pairs += 1
        if self.layer_head is not None or self.layer_record is not None:
            if code == "0":
                if self.layer_record is not None:
                    self.layer_records.append(self.layer_record)
                    self.layer_record = None
                if value == "LAYER":
                    self.layer_record = [c]
                    return
                self.write_layers(self.layer_head or [], self.layer_records)
                self.layer_head = None
                self.layer_records = []
                self.table = ""
            else:
                (self.layer_record if self.layer_record is not None else self.layer_head).append(c)
                return
        if code == "0":
            self.want_section_name = False
            if value == "SECTION":
                self.want_section_name = True
                self.write(c)
                return
            if value == "ENDSEC":
                self.section = ""
                self.header_var = ""
                self.write(c)
                return
            if value == "EOF":
                self.eof = True
                self.write(c)
                return
            if self.section == "TABLES":
                self.record_type = value
                self.dimstyle_name = ""
                if value == "TABLE":
                    self.want_table_name = True
                    self.table = ""
                elif value == "ENDTAB":
                    self.table = ""
            elif self.section == "ENTITIES":
                self.current = None
                self.layer_seen = False
                if value not in NOT_COUNTED:
                    self.n_entities += 1
                    self.entity_types[value] = self.entity_types.get(value, 0) + 1
                    self.current = value
            elif self.section == "BLOCKS":
                if value == "BLOCK":
                    self.n_blocks += 1
                elif value not in NOT_COUNTED:
                    self.block_types[value] = self.block_types.get(value, 0) + 1
            elif self.section == "OBJECTS":
                self.in_layout = value == "LAYOUT"
                self.layout_sub = False
            self.write(c)
            return
        if self.want_section_name and code == "2":
            self.section = value.strip().upper()
            self.want_section_name = False
            self.write(c)
            return
        if self.section == "HEADER":
            if code == "9":
                self.header_var = value.strip()
            elif self.header_var == "$ACADVER" and code == "1":
                self.header["acadver"] = value.strip()
            elif self.header_var == "$INSUNITS" and code == "70":
                self.header["insunits"] = value.strip()
            elif self.header_var in ("$EXTMIN", "$EXTMAX") and code in ("10", "20"):
                self.ext[("min_" if self.header_var == "$EXTMIN" else "max_") + ("x" if code == "10" else "y")] = to_num(value)
        elif self.section == "TABLES" and self.want_table_name and code == "2":
            self.want_table_name = False
            self.table = value.strip().upper()
            if self.table == "LAYER":
                self.layer_head = [c]  # "0 TABLE" is already written; buffer from "2 LAYER"
                return
        elif self.section == "TABLES" and self.record_type == "DIMSTYLE" and code in ("2", "340"):
            if code == "2":
                self.dimstyle_name = value.strip().upper()
            elif self.dimstyle_name:
                self.dim_style[self.dimstyle_name] = value.strip()
        elif self.section == "ENTITIES" and self.current and not self.layer_seen and code == "8":
            self.layer_seen = True
            name = value.strip()
            self.by_layer[name] = self.by_layer.get(name, 0) + 1
        elif self.section == "OBJECTS" and self.in_layout and code == "100":
            self.layout_sub = value.strip() == "AcDbLayout"
        elif self.section == "OBJECTS" and self.in_layout and self.layout_sub and code == "1":
            self.in_layout = False
            if len(self.layouts) < 200:
                self.layouts.append(value.strip())
        self.write(c)

    def write_layers(self, head, records):
        info = []
        for r in records:
            name = next((x[2].strip() for x in r if x[0] == "2"), "")
            ix = next((i for i, x in enumerate(r) if x[0] == "62"), -1)
            color = (to_num(r[ix][2]) if ix >= 0 else None)
            color = int(color) if color is not None else 7
            flags = to_num(next((x[2] for x in r if x[0] == "70"), None)) or 0
            info.append((r, name, ix, color, int(flags)))
        all_off = len(info) > 0 and all(x[3] < 0 for x in info)
        self.all_on = not self.dwg_layers and all_off
        for r, name, ix, color, flags in info:
            src = (self.dwg_layers or {}).get(name)
            if src:
                want = abs(color or 7) if src["on"] else -abs(color or 7)
                if want != color:
                    self.n_fixed += 1
                    color = want
            elif self.all_on and color < 0:
                self.n_fixed += 1
                color = abs(color)
            if ix >= 0:
                r[ix] = (r[ix][0], r[ix][1], str(color).rjust(6))
            self.layers.append({"name": name, "color": abs(color) or 7, "visible": color >= 0, "frozen": (flags & 1) == 1, "entity_count": 0})
        for c in head:
            self.write(c)
        for r, *_ in info:
            for c in r:
                self.write(c)

    def finish(self):
        if self.buffered is not None:
            r, self.buffered = self.buffered, None
            for x in self.convert_record(r):
                self.raw(x)
        if self.layer_head is not None or self.layer_record is not None:
            if self.layer_record is not None:
                self.layer_records.append(self.layer_record)
            self.write_layers(self.layer_head or [], self.layer_records)
            self.layer_head = self.layer_record = None


def normalise_dxf(in_path, out_path, dwg_layers=None, on_progress=None):
    total = os.path.getsize(in_path)
    with open(in_path, "rb") as f:
        head = f.read(256 * 1024)
    if head[:18] == b"AutoCAD Binary DXF":
        raise NormaliseError("BINARY_DXF", "Bản vẽ là DXF dạng nhị phân — trình xem chỉ đọc DXF dạng chữ; lưu lại bản vẽ dạng DXF chữ (ASCII) hoặc tải tệp DWG.")
    encoding, acadver = dxf_encoding(head.decode("latin-1"))
    tmp = out_path + ".part"
    last = 0.0
    with open(in_path, "r", encoding="utf-8-sig" if encoding == "utf-8" else encoding, errors="replace", newline="") as src, \
            open(tmp, "w", encoding="utf-8", newline="\n") as out:
        n = Normaliser(out, dwg_layers)
        code_line = None
        for raw in src:
            line = raw.rstrip("\n")
            if line.endswith("\r"):
                line = line[:-1]
            if code_line is None:
                if line == "" and n.eof:
                    continue
                code_line = line
                continue
            code = code_line.strip()
            if not re.match(r"^-?\d{1,4}$", code):
                raise NormaliseError("BAD_FILE", 'Bản vẽ DXF sai cấu trúc (mã nhóm "%s" không hợp lệ ở cặp thứ %d) — đề nghị tư vấn xuất lại bản vẽ.' % (code[:20], n.n_pairs + 1))
            n.pair((code, code_line.rstrip(), line))
            code_line = None
            if on_progress and time.time() - last > 0.5:
                last = time.time()
                on_progress(min(99.0, src.buffer.tell() / max(1, total) * 100) if hasattr(src, "buffer") else None)
        n.finish()
    if not n.eof:
        os.remove(tmp)
        raise NormaliseError("BAD_FILE", "Bản vẽ DXF không đầy đủ (thiếu phần kết thúc EOF) — bản vẽ bị cắt hoặc hỏng; đề nghị tư vấn xuất lại.")
    if n.n_entities == 0:
        os.remove(tmp)
        raise NormaliseError("EMPTY", "Bản vẽ không có đối tượng nào ở không gian vẽ (Model) để hiển thị.")
    os.replace(tmp, out_path)
    for l in n.layers:
        l["entity_count"] = n.by_layer.get(l["name"], 0)
    warnings = []
    if n.all_on:
        warnings.append("Mọi lớp (%d) đều đang tắt trong bản vẽ — đã bật hết để xem; tắt lớp không cần bằng danh sách lớp." % len(n.layers))
    not_drawn = {}
    for k, c in list(n.entity_types.items()) + list(n.block_types.items()):
        if k not in DRAWABLE and k not in NO_WARNING:
            not_drawn[k] = not_drawn.get(k, 0) + c
    for k, c in sorted(not_drawn.items(), key=lambda a: -a[1])[:10]:
        warnings.append("%s đối tượng %s (%s) trình xem chưa vẽ được — mở bằng phần mềm CAD để xem đủ." % (format(c, ",").replace(",", "."), TYPE_LABEL.get(k, k), k))
    e = n.ext
    has_ext = all(isinstance(e.get(k), float) and abs(e[k]) < 1e19 for k in ("min_x", "min_y", "max_x", "max_y")) and e["max_x"] >= e["min_x"] and e["max_y"] >= e["min_y"]
    ver = n.header.get("acadver") if re.match(r"^AC\d{4}$", n.header.get("acadver") or "") else acadver
    units = to_num(n.header.get("insunits"))
    units = int(units) if units is not None and units == int(units) and 0 <= units <= 24 else None
    return {
        "dxf_version": ver if ver and re.match(r"^AC\d{4}$", ver) else None, "units": units_of(units),
        "extents": {k: e[k] for k in ("min_x", "min_y", "max_x", "max_y")} if has_ext else None,
        "layers": n.layers, "layouts": n.layouts, "entity_types": n.entity_types, "n_entities": n.n_entities, "n_blocks": n.n_blocks,
        "n_layers_fixed": n.n_fixed, "n_styles_fixed": n.n_styles_fixed, "n_texts_tcvn3": n.n_tcvn3, "n_texts_vni": n.n_vni,
        "n_mtext_unwrapped": n.n_mtext, "warnings": warnings, "encoding_in": encoding, "bytes_out": n.bytes_out,
    }


# ---- LibreDWG

def dwg_tool():
    exe = os.environ.get("DWG2DXF") or shutil.which("dwg2dxf")
    layers = shutil.which("dwglayers", path=os.path.dirname(exe)) if exe else None
    return exe, layers or shutil.which("dwglayers")


def dwg_version():
    exe, _ = dwg_tool()
    if not exe:
        return None
    try:
        r = subprocess.run([exe, "--version"], capture_output=True, text=True, timeout=10)
        m = re.search(r"\d+\.\d+(\.\d+)?", r.stdout + r.stderr)
        return m.group(0) if m else "?"
    except Exception:
        return None


def main(req_path):
    t0 = time.time()
    with open(req_path, encoding="utf-8") as f:
        req = json.load(f)
    if req.get("protocol") != 1:
        raise NormaliseError("BAD_REQUEST", "Giao thức yêu cầu không được hỗ trợ")
    src = req["in_path"]
    fmt = (req.get("format") or "").lower()
    if not fmt:
        with open(src, "rb") as f:
            fmt = "dwg" if f.read(4).startswith(b"AC10") else "dxf"
    limit = float(req.get("time_limit_s", 600))
    tmp_dxf = None
    layers = None

    def prog(stage, pct):
        emit({"progress": {"stage": stage, "done": round(pct, 1) if pct is not None else None, "total": 100, "elapsed_s": round(time.time() - t0, 1)}})

    if fmt == "dwg":
        exe, layers_exe = dwg_tool()
        if not exe:
            raise NormaliseError("TOOL_MISSING", "Máy chủ chưa cài công cụ đọc bản vẽ DWG (LibreDWG) — báo quản trị hệ thống; bản vẽ vẫn tải xuống được.")
        prog("DWG2DXF", 2)
        tmp_dxf = req["out_path"] + ".dwg2dxf.dxf"
        try:
            r = subprocess.run([exe, "-v0", "-y", "-o", tmp_dxf, src], stdin=subprocess.DEVNULL, capture_output=True, timeout=limit)
        except subprocess.TimeoutExpired:
            raise NormaliseError("TIMEOUT", "Chuyển bản vẽ quá thời gian cho phép — thử lại hoặc báo quản trị.")
        if not os.path.exists(tmp_dxf) or os.path.getsize(tmp_dxf) == 0:
            raise NormaliseError("BAD_FILE", "Không đọc được bản vẽ DWG (công cụ báo lỗi mã %s) — bản vẽ có thể hỏng hoặc phiên bản AutoCAD chưa hỗ trợ; "
                                             "đề nghị tư vấn lưu lại bằng AutoCAD (bản 2018 trở về trước) hoặc xuất DXF." % r.returncode)
        if layers_exe:
            prog("LAYERS", 55)
            try:
                l = subprocess.run([layers_exe, "-f", src], stdin=subprocess.DEVNULL, capture_output=True, timeout=min(120, limit))
                if l.returncode == 0:
                    layers = read_dwg_layers(l.stdout.decode("utf-8", "replace"))
            except subprocess.TimeoutExpired:
                pass
    start = 60 if fmt == "dwg" else 5
    prog("NORMALISE", start)
    try:
        info = normalise_dxf(tmp_dxf or src, req["out_path"], layers, lambda p: prog("NORMALISE", start + (90 - start) * ((p or 0) / 100)))
    finally:
        if tmp_dxf and os.path.exists(tmp_dxf):
            os.remove(tmp_dxf)
    info["converter_version"] = ("LibreDWG dwg2dxf %s; " % (dwg_version() or "?") if fmt == "dwg" else "") + "normaliser 1.1"
    info["source_format"] = fmt.upper()
    with open(req["info_path"], "w", encoding="utf-8") as f:
        json.dump(info, f, ensure_ascii=False)
    emit({"done": {"ok": True, "n_entities": info["n_entities"], "n_layers": len(info["layers"]), "bytes_out": info["bytes_out"], "sec_total": round(time.time() - t0, 1)}})


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "--request":
        sys.stderr.write("usage: python -I dwg_to_dxf.py --request <request.json>\n")
        sys.exit(64)
    try:
        main(sys.argv[2])
    except NormaliseError as e:
        emit({"error": {"code": e.code, "message": e.message}})
        sys.exit(2)
    except Exception as ex:
        emit({"error": {"code": "BAD_FILE", "message": "Không chuyển được bản vẽ (%s)" % type(ex).__name__}})
        sys.stderr.write("dwg_to_dxf: %r\n" % (ex,))
        sys.exit(2)
