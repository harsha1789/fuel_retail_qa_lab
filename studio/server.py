"""
Recon Studio - a visual, step-by-step walkthrough of data reconciliation.

    python3 studio/server.py            # opens http://127.0.0.1:8765 in your browser

Local only (binds to 127.0.0.1). Databases are opened READ-ONLY, so nothing you type in the
editor can damage the lab data (temporary tables are allowed - they live in memory).
Uses only the Python standard library.
"""
import json
import mimetypes
import sqlite3
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STUDIO = ROOT / "studio"
WH = ROOT / "warehouse"
sys.path.insert(0, str(ROOT / "tools"))
from run_sql import register_functions, split_statements  # noqa: E402
from dq_runner import parse_checks  # noqa: E402

PORT = 8765
MAX_ROWS = 500
TIMEOUT_S = 90
LOCK = threading.Lock()
CONNS = {}


def db_path(db, release):
    if db == "big":
        return WH / "big_recon.db"
    return WH / f"energy_dw_r{release}.db"


def get_conn(db, release):
    key = (db, release)
    if key in CONNS:
        return CONNS[key]
    p = db_path(db, release)
    if not p.exists():
        raise FileNotFoundError(p.name)
    con = sqlite3.connect(f"file:{p}?mode=ro", uri=True, check_same_thread=False)
    register_functions(con)
    if db == "dw":
        for alias, rel in [("r10", "1.0"), ("r11", "1.1")]:
            rp = WH / f"energy_dw_r{rel}.db"
            if rp.exists():
                con.execute(f"ATTACH DATABASE 'file:{rp}?mode=ro' AS {alias}")
    CONNS[key] = con
    return con


def reset_conns():
    for c in CONNS.values():
        try:
            c.close()
        except Exception:
            pass
    CONNS.clear()


def execute(con, sql):
    deadline = time.time() + TIMEOUT_S
    con.set_progress_handler(lambda: 1 if time.time() > deadline else 0, 100000)
    try:
        results = []
        for stmt in split_statements(sql):
            t0 = time.perf_counter()
            cur = con.execute(stmt)
            if cur.description is None:
                continue
            cols = [d[0] for d in cur.description]
            rows = cur.fetchmany(MAX_ROWS + 1)
            results.append({"columns": cols, "rows": [list(r) for r in rows[:MAX_ROWS]],
                            "truncated": len(rows) > MAX_ROWS, "ms": round((time.perf_counter() - t0) * 1000)})
        return results
    finally:
        con.set_progress_handler(None, 0)


def status():
    return {
        "r1.0": (WH / "energy_dw_r1.0.db").exists(),
        "r1.1": (WH / "energy_dw_r1.1.db").exists(),
        "big": (WH / "big_recon.db").exists(),
    }


def build(what):
    with LOCK:
        reset_conns()
        if what == "releases":
            cmds = [[sys.executable, "pipeline/etl.py", "--release", "1.1"],
                    [sys.executable, "pipeline/etl.py", "--release", "1.0"]]
        elif what == "big":
            cmds = [[sys.executable, "tools/make_big_recon.py"]]
        else:
            raise ValueError(what)
        log = ""
        for c in cmds:
            p = subprocess.run(c, cwd=ROOT, capture_output=True, text=True)
            log += p.stdout + p.stderr
            if p.returncode:
                raise RuntimeError(log)
        return log


def run_dq(release):
    con = get_conn("dw", release)
    out = []
    for c in parse_checks((ROOT / "tests" / "dq_checks.sql").read_text()):
        t0 = time.perf_counter()
        try:
            n = con.execute(c["sql"]).fetchone()[0] or 0
            st = "PASS" if n == 0 else "FAIL"
        except sqlite3.Error as e:
            n, st = None, f"ERROR: {e}"
        out.append([c["id"], c["severity"], st, n, round((time.perf_counter() - t0) * 1000), c["desc"]])
    return [{"columns": ["check_id", "severity", "status", "failing_records", "ms", "description"],
             "rows": out, "truncated": False, "ms": sum(r[4] for r in out)}]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/status":
            return self.send(200, status())
        if path in ("/", ""):
            path = "/index.html"
        base = STUDIO
        if path.startswith("/dashboard/"):
            base, path = ROOT / "dashboard", path[len("/dashboard"):]
        f = (base / path.lstrip("/")).resolve()
        if base not in f.parents or not f.is_file():
            return self.send(404, {"error": "not found"})
        self.send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream")

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            if self.path == "/api/run":
                with LOCK:
                    con = get_conn(body.get("db", "dw"), body.get("release", "1.0"))
                    t0 = time.perf_counter()
                    setup = execute(con, body.get("setup") or "")  # noqa: F841 (prep statements)
                    t1 = time.perf_counter()
                    res = execute(con, body["sql"])
                    return self.send(200, {"results": res, "setup_ms": round((t1 - t0) * 1000),
                                           "ms": round((time.perf_counter() - t1) * 1000)})
            if self.path == "/api/dq":
                with LOCK:
                    return self.send(200, {"results": run_dq(body.get("release", "1.0")), "setup_ms": 0, "ms": 0})
            if self.path == "/api/build":
                return self.send(200, {"log": build(body["what"]), "status": status()})
            return self.send(404, {"error": "unknown endpoint"})
        except FileNotFoundError as e:
            self.send(200, {"error": f"Database {e} not found.", "missing": True})
        except sqlite3.OperationalError as e:
            msg = str(e)
            if "interrupted" in msg:
                msg = f"Query stopped after {TIMEOUT_S}s. On big tables, check your joins use indexed keys."
            if "readonly" in msg:
                msg += "  (The lab databases are read-only here. Use CREATE TEMP TABLE for scratch work.)"
            self.send(200, {"error": msg})
        except Exception as e:  # noqa: BLE001
            self.send(200, {"error": f"{type(e).__name__}: {e}"})


def main():
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}"
    print(f"Recon Studio running at {url}   (Ctrl-C to stop)")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")


if __name__ == "__main__":
    main()
