"""
Tiny SQL runner for the lab (no install needed).

    python3 tools/run_sql.py -q "SELECT COUNT(*) FROM fact_sales"
    python3 tools/run_sql.py sql/lab01_data_profiling.sql
    python3 tools/run_sql.py --db warehouse/energy_dw_r1.0.db -q "..."
    python3 tools/run_sql.py -i                     # interactive prompt (end statements with ;)

The release databases are attached automatically as r10 and r11, so you can write
    SELECT COUNT(*) FROM r10.fact_sales;   -- release 1.0
    SELECT COUNT(*) FROM r11.fact_sales;   -- release 1.1

Prefer a GUI? Open warehouse/energy_dw.db in DBeaver or "DB Browser for SQLite".
"""
import argparse
import hashlib
import sqlite3
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_ROWS = 50


def show(cur, sql):
    print("\n>>> " + " ".join(sql.split())[:160])
    if cur.description is None:
        print("(ok)")
        return
    cols = [d[0] for d in cur.description]
    rows = cur.fetchmany(MAX_ROWS + 1)
    more = len(rows) > MAX_ROWS
    rows = rows[:MAX_ROWS]
    fmt = lambda v: "NULL" if v is None else (f"{v:,.2f}" if isinstance(v, float) else repr(v) if isinstance(v, str) and v != v.strip() else str(v))
    data = [[fmt(v) for v in r] for r in rows]
    widths = [min(max([len(c)] + [len(r[i]) for r in data]), 60) for i, c in enumerate(cols)]
    print(" | ".join(c.ljust(w) for c, w in zip(cols, widths)))
    print("-+-".join("-" * w for w in widths))
    for r in data:
        print(" | ".join(v[:60].ljust(w) for v, w in zip(r, widths)))
    print(f"({len(rows)} row{'s' if len(rows) != 1 else ''}{', more rows not shown' if more else ''})")


def register_functions(con):
    """SQLite has no hash functions - add the ones SQL Server / Databricks have built in.
    md5(text)    -> hex string            (SQL Server: HASHBYTES('MD5', ...), Databricks: md5())
    hash32(text) -> integer 0..4294967295 (SQL Server: BINARY_CHECKSUM, Databricks: xxhash64())
    Both return NULL for NULL input."""
    con.create_function("md5", 1, lambda s: None if s is None else hashlib.md5(str(s).encode()).hexdigest(), deterministic=True)
    con.create_function("hash32", 1, lambda s: None if s is None else int(hashlib.md5(str(s).encode()).hexdigest()[:8], 16), deterministic=True)


def is_comment_only(stmt):
    return all(l.strip().startswith("--") or not l.strip() for l in stmt.splitlines())


def split_statements(script):
    """Split on ';' but only where the statement is complete (ignores ';' inside strings)."""
    out, buf = [], ""
    for piece in script.split(";"):
        buf += piece + ";"
        if sqlite3.complete_statement(buf):
            out.append(buf)
            buf = ""
    if buf.strip(" \n;"):
        out.append(buf.rstrip(";"))
    return [s.strip() for s in out if s.strip().rstrip(";").strip() and not is_comment_only(s.rstrip(";"))]


def run(con, script):
    for stmt in split_statements(script):
        try:
            t0 = time.perf_counter()
            show(con.execute(stmt), stmt)
            print(f"[{time.perf_counter() - t0:.2f}s]")
        except sqlite3.Error as e:
            print(f"\n>>> {' '.join(stmt.split())[:160]}\nERROR: {e}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file", nargs="?")
    ap.add_argument("-q", "--query")
    ap.add_argument("-i", "--interactive", action="store_true")
    ap.add_argument("--db", default=str(ROOT / "warehouse" / "energy_dw.db"))
    a = ap.parse_args()
    if not Path(a.db).exists():
        sys.exit(f"{a.db} not found - run: python3 pipeline/etl.py --release 1.0")
    con = sqlite3.connect(a.db)
    register_functions(con)
    for alias, rel in [("r10", "1.0"), ("r11", "1.1")]:
        p = ROOT / "warehouse" / f"energy_dw_r{rel}.db"
        if p.exists():
            con.execute(f"ATTACH DATABASE '{p}' AS {alias}")
    if a.query:
        run(con, a.query)
    elif a.file:
        run(con, Path(a.file).read_text())
    elif a.interactive:
        print("SQL prompt - end with ';'  (Ctrl-D to quit)")
        buf = ""
        try:
            while True:
                buf += input("sql> " if not buf else "...> ") + "\n"
                if sqlite3.complete_statement(buf):
                    run(con, buf)
                    buf = ""
        except EOFError:
            pass
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
