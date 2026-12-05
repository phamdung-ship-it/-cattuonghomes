# -*- coding: utf-8 -*-
"""CAD sidecar: a small HTTP job runner for the IFC quantity reader, the 2D takeoff reader and DWG → DXF for the viewer.

One job runs at a time (FIFO); each job is a fresh `python -I <reader>.py --request <req.json>` child, supervised like the Khối's
giam_sat.py: RSS of the whole process tree capped at CAD_MAX_RSS_MB, wall time at CAD_TIME_LIMIT_S, cancel = terminate, 5 s, kill.

Env: PORT (8090), CAD_TOKEN (when set, every request but /health needs header X-Cad-Token), CAD_MAX_RSS_MB (3072),
     CAD_TIME_LIMIT_S (1800), CAD_THREADS (4), CAD_MAX_UPLOAD_MB (400), CAD_WORK_DIR (a temp dir), DWG2DXF (path of dwg2dxf).

  GET    /health                 {"ok": true, "versions": {python, ifcopenshell, ezdxf, shapely, dwg2dxf}}
  POST   /jobs?kind=ifc|dxf|dwg2dxf[&options=<url-encoded JSON>]   body = the file bytes → 202 {"id"}
         dxf options: {"convention": {...}, "kind": "PLAN|SECTION|ELEVATION|OTHER", "sheet_no": 1, "name": "..."}
         dwg2dxf options: {"format": "dwg|dxf"} (default: sniffed from the bytes)
  GET    /jobs/{id}              {id, kind, status: QUEUED|RUNNING|DONE|FAILED|CANCELLED, queue_position, progress, peak_rss_mb,
                                  sec_total, error: {code, message} | null, summary}
  GET    /jobs/{id}/result       ifc: NDJSON; dxf: the reader JSON; dwg2dxf: the normalised DXF
  GET    /jobs/{id}/layout       ifc: the layout JSON (ifc_layout.py)
  GET    /jobs/{id}/info         dwg2dxf: layers, entities, extents, warnings
  DELETE /jobs/{id}              cancel when queued or running, delete its files
Job folders are removed on DELETE or 2 h after the job ends.
"""
import hmac
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = {"ifc": "read_ifc.py", "dxf": "read_dxf.py", "dwg2dxf": "dwg_to_dxf.py"}
KEEP_S = 2 * 3600
MB = 1048576


def env_int(name, default):
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


TOKEN = os.environ.get("CAD_TOKEN") or None
MAX_RSS_MB = env_int("CAD_MAX_RSS_MB", 3072)
TIME_LIMIT_S = env_int("CAD_TIME_LIMIT_S", 1800)
THREADS = env_int("CAD_THREADS", 4)
MAX_UPLOAD = env_int("CAD_MAX_UPLOAD_MB", 400) * MB
WORK_DIR = os.environ.get("CAD_WORK_DIR") or tempfile.mkdtemp(prefix="cad-jobs-")

MESSAGES = {
    "OUT_OF_MEMORY": "Tệp cần nhiều bộ nhớ hơn cấu hình cho phép (%d MB) — báo quản trị" % MAX_RSS_MB,
    "TIMEOUT": "Xử lý quá thời gian cho phép (%d phút)" % round(TIME_LIMIT_S / 60),
    "CANCELLED": "Đã hủy",
}

lock = threading.Lock()
wake = threading.Condition(lock)
jobs = {}
queue = []


class Job:
    def __init__(self, kind, options):
        self.id = uuid.uuid4().hex
        self.kind = kind
        self.options = options
        self.dir = os.path.join(WORK_DIR, self.id)
        self.status = "QUEUED"
        self.progress = None
        self.peak_rss_mb = 0
        self.sec_total = None
        self.error = None
        self.summary = None
        self.cancel = False
        self.ended_at = None
        os.makedirs(self.dir)

    def path(self, name):
        return os.path.join(self.dir, name)

    def view(self):
        pos = queue.index(self.id) + 1 if self.id in queue else None
        return {"id": self.id, "kind": self.kind, "status": self.status, "queue_position": pos, "progress": self.progress,
                "peak_rss_mb": self.peak_rss_mb, "sec_total": self.sec_total, "error": self.error, "summary": self.summary}


def child_env():
    env = {"PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"}
    for k in ("PATH", "TMPDIR", "LD_LIBRARY_PATH", "LANG", "DWG2DXF"):
        if k in os.environ:
            env[k] = os.environ[k]
    return env


def request_for(job):
    o = job.options
    if job.kind == "ifc":
        return {"protocol": 1, "ifc_path": job.path("input"), "out_path": job.path("out.ndjson"), "threads": THREADS, "time_limit_s": TIME_LIMIT_S,
                "max_elements": 300000, "max_pset_bytes": 65536, "progress_every": 500, "openings": True, "layout": True}
    if job.kind == "dxf":
        return {"protocol": 1, "out_path": job.path("out.json"), "convention": o.get("convention") or {},
                "sheets": [{"sheet_no": o.get("sheet_no", 1), "path": job.path("input"), "kind": o.get("kind") or "OTHER", "name": o.get("name") or ""}]}
    return {"protocol": 1, "in_path": job.path("input"), "out_path": job.path("out.dxf"), "info_path": job.path("info.json"),
            "format": o.get("format") or "", "time_limit_s": TIME_LIMIT_S}


def tree_rss(psutil, proc):
    try:
        root = psutil.Process(proc.pid)
        return sum(p.memory_info().rss for p in [root] + root.children(recursive=True)) / MB
    except psutil.Error:
        return 0.0


def stop_tree(psutil, proc):
    try:
        root = psutil.Process(proc.pid)
        procs = [root] + root.children(recursive=True)
    except psutil.Error:
        return
    for p in procs:
        try:
            p.terminate()
        except psutil.Error:
            pass
    _, alive = psutil.wait_procs(procs, timeout=5)
    for p in alive:
        try:
            p.kill()
        except psutil.Error:
            pass


def run(job):
    import psutil
    t0 = time.time()
    req = job.path("request.json")
    with open(req, "w", encoding="utf-8") as f:
        json.dump(request_for(job), f, ensure_ascii=False)
    result = {"done": None, "error": None}
    with open(job.path("stderr.txt"), "wb") as err:
        proc = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, SCRIPTS[job.kind]), "--request", req], cwd=job.dir, env=child_env(),
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=err, shell=False)

        def read_stdout():
            for line in proc.stdout:
                try:
                    o = json.loads(line.decode("utf-8", "replace"))
                except ValueError:
                    continue
                if "progress" in o:
                    job.progress = o["progress"]
                elif "error" in o:
                    result["error"] = o["error"]
                elif "done" in o:
                    result["done"] = o["done"]

        reader = threading.Thread(target=read_stdout, daemon=True)
        reader.start()
        stop = None
        last = 0.0
        while proc.poll() is None:
            time.sleep(0.25)
            now = time.time()
            if now - last >= 1.0:
                last = now
                r = tree_rss(psutil, proc)
                job.peak_rss_mb = max(job.peak_rss_mb, round(r))
                if r > MAX_RSS_MB:
                    stop = "OUT_OF_MEMORY"
                elif now - t0 > TIME_LIMIT_S:
                    stop = "TIMEOUT"
            if stop is None and job.cancel:
                stop = "CANCELLED"
            if stop:
                stop_tree(psutil, proc)
                break
        reader.join(timeout=2)
        proc.wait()
    job.sec_total = round(time.time() - t0, 1)
    if stop:
        job.status = "CANCELLED" if stop == "CANCELLED" else "FAILED"
        job.error = {"code": stop, "message": MESSAGES[stop]}
    elif proc.returncode == 0 and result["done"]:
        job.status = "DONE"
        job.summary = result["done"]
    elif result["error"]:
        job.status = "FAILED"
        job.error = result["error"]
    else:  # killed by the OS (OOM killer) or a native crash in the geometry kernel
        job.status = "FAILED"
        code = "OUT_OF_MEMORY" if proc.returncode in (-9, 137) else "BAD_FILE"
        job.error = {"code": code, "message": "Công cụ đọc dừng bất thường (mã %s)" % proc.returncode}
    try:
        os.remove(job.path("input"))
    except OSError:
        pass


def worker():
    while True:
        with wake:
            while not queue:
                wake.wait()
            job = jobs[queue.pop(0)]
            if job.cancel:
                continue
            job.status = "RUNNING"
        try:
            run(job)
        except Exception as e:  # never bring the service down
            job.status = "FAILED"
            job.error = {"code": "BAD_FILE", "message": "Máy chủ không chạy được việc (%s)" % type(e).__name__}
        job.ended_at = time.time()


def janitor():
    while True:
        time.sleep(300)
        now = time.time()
        with lock:
            old = [j for j in jobs.values() if j.ended_at and now - j.ended_at > KEEP_S]
            for j in old:
                del jobs[j.id]
        for j in old:
            shutil.rmtree(j.dir, ignore_errors=True)


def versions():
    out = {"python": sys.version.split()[0]}
    for name in ("ifcopenshell", "ezdxf", "shapely"):
        try:
            m = __import__(name)
            out[name] = getattr(m, "version", None) if name == "ifcopenshell" else getattr(m, "__version__", None)
        except Exception:
            out[name] = None
    sys.path.insert(0, HERE)
    import dwg_to_dxf
    out["dwg2dxf"] = dwg_to_dxf.dwg_version()
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "cad-sidecar"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def fail(self, code, message):
        self.send_json(code, {"error": {"code": str(code), "message": message}})

    def authorised(self):
        if TOKEN is None or hmac.compare_digest(self.headers.get("X-Cad-Token", ""), TOKEN):
            return True
        self.fail(401, "Thiếu hoặc sai khóa truy cập")
        return False

    def route(self):
        u = urlparse(self.path)
        parts = [p for p in u.path.split("/") if p]
        return u, parts

    def job_of(self, parts):
        with lock:
            job = jobs.get(parts[1]) if len(parts) >= 2 else None
        if job is None:
            self.fail(404, "Không tìm thấy việc")
        return job

    def do_GET(self):
        u, parts = self.route()
        if parts == ["health"]:
            return self.send_json(200, {"ok": True, "versions": versions()})
        if not self.authorised():
            return
        if not parts or parts[0] != "jobs" or len(parts) not in (2, 3):
            return self.fail(404, "Không có đường dẫn này")
        job = self.job_of(parts)
        if job is None:
            return
        if len(parts) == 2:
            with lock:
                return self.send_json(200, job.view())
        files = {("ifc", "result"): ("out.ndjson", "application/x-ndjson"), ("ifc", "layout"): ("out.layout.json", "application/json"),
                 ("dxf", "result"): ("out.json", "application/json"), ("dwg2dxf", "result"): ("out.dxf", "application/dxf"),
                 ("dwg2dxf", "info"): ("info.json", "application/json")}
        f = files.get((job.kind, parts[2]))
        if f is None:
            return self.fail(404, "Việc này không có kết quả đó")
        path = job.path(f[0])
        if job.status != "DONE" or not os.path.exists(path):
            return self.fail(409, "Việc chưa xong hoặc không có kết quả")
        self.send_response(200)
        self.send_header("Content-Type", f[1] + ("; charset=utf-8" if f[1] != "application/dxf" else ""))
        self.send_header("Content-Length", str(os.path.getsize(path)))
        self.end_headers()
        with open(path, "rb") as src:
            shutil.copyfileobj(src, self.wfile, MB)

    def do_POST(self):
        u, parts = self.route()
        if not self.authorised():
            return
        if parts != ["jobs"]:
            return self.fail(404, "Không có đường dẫn này")
        q = parse_qs(u.query)
        kind = (q.get("kind") or [""])[0]
        if kind not in SCRIPTS:
            return self.fail(400, "Loại việc không hợp lệ")
        try:
            options = json.loads((q.get("options") or ["{}"])[0])
            if not isinstance(options, dict):
                raise ValueError
        except ValueError:
            return self.fail(400, "Tùy chọn không hợp lệ")
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.fail(411, "Thiếu độ dài tệp")
        if size <= 0:
            return self.fail(400, "Tệp rỗng")
        if size > MAX_UPLOAD:
            return self.fail(413, "Tệp lớn hơn giới hạn %d MB" % (MAX_UPLOAD // MB))
        job = Job(kind, options)
        left = size
        with open(job.path("input"), "wb") as out:
            while left > 0:
                chunk = self.rfile.read(min(MB, left))
                if not chunk:
                    break
                out.write(chunk)
                left -= len(chunk)
        if left:
            shutil.rmtree(job.dir, ignore_errors=True)
            return self.fail(400, "Tệp gửi lên không đủ")
        with wake:
            jobs[job.id] = job
            queue.append(job.id)
            wake.notify()
        self.send_json(202, {"id": job.id})

    def do_DELETE(self):
        u, parts = self.route()
        if not self.authorised():
            return
        if len(parts) != 2 or parts[0] != "jobs":
            return self.fail(404, "Không có đường dẫn này")
        job = self.job_of(parts)
        if job is None:
            return
        job.cancel = True
        with lock:
            if job.id in queue:
                queue.remove(job.id)
                job.status = "CANCELLED"
                job.ended_at = time.time()
        while job.status == "RUNNING":
            time.sleep(0.2)
        with lock:
            jobs.pop(job.id, None)
        shutil.rmtree(job.dir, ignore_errors=True)
        self.send_json(200, {"id": job.id, "status": job.status})


def main():
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=janitor, daemon=True).start()
    port = env_int("PORT", 8090)
    httpd = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    sys.stderr.write("cad sidecar on :%d, work dir %s\n" % (port, WORK_DIR))
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
