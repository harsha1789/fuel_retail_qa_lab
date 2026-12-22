"""
Automated data-quality check runner - the "automate repetitive checks" part.
(SQLite has no stored procedures; this is the Python equivalent. The SQL Server version of the
same idea is in sql/tsql_stored_procedure_example.sql.)

    python3 tools/dq_runner.py                         # run tests/dq_checks.sql on the current warehouse
    python3 tools/dq_runner.py --db warehouse/energy_dw_r1.0.db
    python3 tools/dq_runner.py --checks my_checks.sql

What it does - the same as a scheduled stored procedure / pipeline validation step would:
  1. reads every '-- @check:' block from the checks file
  2. runs it, times it, PASS if it returns 0
  3. appends results to a history database (output/dq_history.db) -> trend over runs and releases
  4. writes a CSV report and exits with code 1 if any Critical check fails  (= a CI/CD quality gate)
"""
import argparse
import csv
import datetime as dt
import re
import sqlite3
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from run_sql import register_functions  # noqa: E402


def parse_checks(text):
    checks = []
    for block in re.split(r"(?m)^-- @check:", text)[1:]:
        header, _, body = block.partition("\n")
        cid, desc, sev = [p.strip() for p in header.split("|")]
        sql = "\n".join(l for l in body.splitlines() if not l.strip().startswith("--")).strip()
        checks.append({"id": cid, "desc": desc, "severity": sev, "sql": sql.rstrip(";")})
    return checks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=str(ROOT / "warehouse" / "energy_dw.db"))
    ap.add_argument("--checks", default=str(ROOT / "tests" / "dq_checks.sql"))
    a = ap.parse_args()

    con = sqlite3.connect(a.db)
    register_functions(con)
    try:
        release = con.execute("SELECT load_release FROM fact_sales LIMIT 1").fetchone()[0]
    except sqlite3.Error:
        release = "n/a"
    run_id = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    results = []
    print(f"DQ run {run_id}  db={Path(a.db).name}  release={release}\n")
    print(f"{'ID':<9} {'Sev':<9} {'Result':<6} {'Failing':>8} {'Secs':>6}  Description")
    print("-" * 95)
    for c in parse_checks(Path(a.checks).read_text()):
        t0 = time.perf_counter()
        try:
            failing = con.execute(c["sql"]).fetchone()[0] or 0
            status = "PASS" if failing == 0 else "FAIL"
        except sqlite3.Error as e:
            failing, status = None, "ERROR"
            c["desc"] += f"  [{e}]"
        secs = time.perf_counter() - t0
        results.append({"run_id": run_id, "release": release, "check_id": c["id"], "severity": c["severity"],
                        "status": status, "failing_records": failing, "seconds": round(secs, 3),
                        "description": c["desc"]})
        print(f"{c['id']:<9} {c['severity']:<9} {status:<6} {'' if failing is None else failing:>8} {secs:>6.2f}  {c['desc']}")
    con.close()

    hist = sqlite3.connect(ROOT / "output" / "dq_history.db")
    hist.execute("""CREATE TABLE IF NOT EXISTS dq_results (run_id TEXT, release TEXT, check_id TEXT, severity TEXT,
                    status TEXT, failing_records INT, seconds REAL, description TEXT)""")
    hist.executemany("INSERT INTO dq_results VALUES (:run_id,:release,:check_id,:severity,:status,:failing_records,:seconds,:description)", results)
    hist.commit()
    hist.close()
    out = ROOT / "output" / f"dq_report_r{release}_{run_id}.csv"
    with open(out, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(results[0].keys()))
        w.writeheader()
        w.writerows(results)

    failed = [r for r in results if r["status"] != "PASS"]
    crit = [r for r in failed if r["severity"] == "Critical"]
    print("-" * 95)
    print(f"{len(results) - len(failed)} passed, {len(failed)} failed/error ({len(crit)} Critical).  Report: {out.relative_to(ROOT)}")
    print("History (all runs): python3 tools/run_sql.py --db output/dq_history.db -q \"SELECT release, check_id, status, failing_records FROM dq_results ORDER BY run_id\"")
    if crit:
        print("QUALITY GATE: FAILED - Critical checks failing, do not promote this load.")
        sys.exit(1)
    print("QUALITY GATE: PASSED")


if __name__ == "__main__":
    main()
