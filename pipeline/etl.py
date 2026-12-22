"""
Northstar Energy - Retail Sales ETL pipeline  (THE SYSTEM UNDER TEST)

    python3 pipeline/etl.py --release 1.0      # first release given to QA
    python3 pipeline/etl.py --release 1.1      # "bug-fix" release -> regression test it!

Flow:  data/source/*.csv  ->  staging (stg_*)  ->  warehouse (dim_*, fact_*)  ->  outputs
Outputs:
    warehouse/energy_dw.db                 current warehouse (SQLite)
    warehouse/energy_dw_r<release>.db      a copy per release (for regression comparison)
    output/daily_station_sales_r<rel>.csv  daily report file sent to the Finance team
    dashboard/data.js                      dataset behind the Sales Dashboard (the "Power BI" model)

NOTE FOR TESTERS: treat this code as a black box first. Test from the requirements
(docs/01_business_requirements.md). Reading the code is a later, "white-box" exercise.
"""
import argparse
import csv
import datetime as dt
import json
import shutil
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "source"
PERIOD_START, PERIOD_END = dt.date(2026, 9, 1), dt.date(2026, 11, 30)


def read_csv(name):
    with open(SRC / name, newline="") as f:
        return list(csv.DictReader(f))


def log(con, step, rows):
    con.execute("INSERT INTO etl_run_log(step, row_count, logged_at) VALUES (?,?,?)",
                (step, rows, dt.datetime.now().isoformat(timespec="seconds")))
    print(f"  {step:<38} {rows:>7} rows")


def load_staging(con):
    """Land every source file as-is (all TEXT) - staging is the 'source of truth' copy for testers."""
    for table, fname in [("stg_stations", "stations.csv"), ("stg_products", "products.csv"),
                         ("stg_loyalty_members", "loyalty_members.csv"), ("stg_tank_dips", "tank_dips.csv"),
                         ("stg_pos_feed_a", "pos_feed_a_transactions.csv"),
                         ("stg_pos_feed_b", "pos_feed_b_transactions.csv")]:
        rows = read_csv(fname)
        cols = list(rows[0].keys())
        con.execute(f"CREATE TABLE {table} ({', '.join(c + ' TEXT' for c in cols)})")
        con.executemany(f"INSERT INTO {table} VALUES ({','.join('?' * len(cols))})",
                        [tuple(r[c] for c in cols) for r in rows])
        log(con, f"load {table}", len(rows))


def build_dims(con):
    con.executescript("""
        CREATE TABLE dim_station AS
            SELECT station_id, station_name, city, state, region, DATE(opened_date) AS opened_date, status
            FROM stg_stations;
        CREATE TABLE dim_product AS
            SELECT UPPER(TRIM(product_code)) AS product_code, product_name, category, unit,
                   CAST(list_price AS REAL) AS list_price
            FROM stg_products;
        CREATE TABLE dim_loyalty AS
            SELECT loyalty_id, tier, DATE(join_date) AS join_date, home_city FROM stg_loyalty_members;
        CREATE TABLE dim_date AS
            WITH RECURSIVE d(dt) AS (SELECT '2026-09-01' UNION ALL SELECT DATE(dt,'+1 day') FROM d WHERE dt < '2026-11-30')
            SELECT dt AS date_key, CAST(STRFTIME('%Y',dt) AS INT) AS year, STRFTIME('%Y-%m',dt) AS year_month,
                   CAST(STRFTIME('%d',dt) AS INT) AS day_of_month, STRFTIME('%w',dt) AS weekday_no FROM d;
    """)
    for t in ["dim_station", "dim_product", "dim_loyalty", "dim_date"]:
        log(con, f"build {t}", con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])


def unify_feeds(con, release):
    """Map both POS feeds to one canonical layout."""
    rows = []
    for r in con.execute("SELECT * FROM stg_pos_feed_a"):
        rows.append(dict(txn_id=r[0], ts_raw=r[1], fmt="%Y-%m-%dT%H:%M:%S", station_id=r[2], product_code=r[3],
                         qty=r[4], unit_price=r[5], amount=r[6], txn_type=r[7], payment_method=r[8],
                         loyalty_id=r[9], source="FEED_A"))
    feed_b_fmt = "%m/%d/%Y %H:%M:%S" if release == "1.0" else "%d/%m/%Y %H:%M:%S"
    for r in con.execute("SELECT * FROM stg_pos_feed_b"):
        rows.append(dict(txn_id=r[0], ts_raw=r[1], fmt=feed_b_fmt, station_id=r[2], product_code=r[3],
                         qty=r[4], unit_price=r[5], amount=r[6], txn_type=r[7], payment_method=r[8],
                         loyalty_id=r[9], source="FEED_B"))
    return rows


def map_payment(raw, release):
    v = (raw or "").strip().upper()
    if release == "1.0":
        return v or None
    # 1.1 refactor: explicit mapping to the reporting codes
    return {"CARD": "CARD", "UPI": "UPI", "CASH": "CASH", "FLEET CARD": "FLEET"}.get(v)


def transform(con, release):
    stations = {r[0] for r in con.execute("SELECT station_id FROM dim_station")}
    products = {r[0]: r[1] for r in con.execute("SELECT product_code, category FROM dim_product")}
    good, rejects = [], []

    for r in unify_feeds(con, release):
        def reject(reason):
            rejects.append((r["txn_id"], r["source"], reason, json.dumps(r)))

        try:
            ts = dt.datetime.strptime(r["ts_raw"], r["fmt"])
        except ValueError:
            reject("BAD_DATE"); continue
        if r["station_id"] not in stations:
            reject("UNKNOWN_STATION"); continue
        if not r["product_code"]:
            reject("MISSING_PRODUCT"); continue
        if not (PERIOD_START <= ts.date() <= PERIOD_END):
            reject("OUT_OF_PERIOD"); continue
        qty, price, amount = float(r["qty"]), float(r["unit_price"]), float(r["amount"])
        if r["txn_type"] == "SALE" and qty <= 0:
            reject("INVALID_QTY"); continue
        if price <= 0:
            reject("INVALID_PRICE"); continue
        if release == "1.0" and r["txn_type"] != "SALE":
            continue                                  # only sales are reported
        if r["product_code"] not in products:         # lookup to product dimension
            continue
        good.append(dict(r, ts=ts, qty=qty, unit_price=price,
                         amount=int(amount) if release == "1.0" else round(amount, 2),
                         payment_method=map_payment(r["payment_method"], release),
                         category=products[r["product_code"]]))

    if release == "1.1":
        # de-duplicate POS re-sends
        seen, deduped = set(), []
        for g in good:
            key = (g["station_id"], g["ts"])
            if key not in seen:
                seen.add(key)
                deduped.append(g)
        good = deduped

    con.execute("""CREATE TABLE fact_sales (
        sales_key INTEGER PRIMARY KEY AUTOINCREMENT, txn_id TEXT, txn_ts TEXT, date_key TEXT, station_id TEXT,
        product_code TEXT, category TEXT, qty REAL, unit_price REAL, amount REAL, txn_type TEXT,
        payment_method TEXT, loyalty_id TEXT, source_system TEXT, load_release TEXT)""")
    con.executemany("""INSERT INTO fact_sales (txn_id, txn_ts, date_key, station_id, product_code, category, qty,
        unit_price, amount, txn_type, payment_method, loyalty_id, source_system, load_release)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    [(g["txn_id"], g["ts"].isoformat(sep=" "), g["ts"].date().isoformat(), g["station_id"],
                      g["product_code"], g["category"], g["qty"], g["unit_price"], g["amount"], g["txn_type"],
                      g["payment_method"], g["loyalty_id"] or None, g["source"], release) for g in good])
    con.execute("CREATE TABLE etl_rejects (txn_id TEXT, source_system TEXT, reject_reason TEXT, raw_record TEXT)")
    con.executemany("INSERT INTO etl_rejects VALUES (?,?,?,?)", rejects)
    log(con, "load fact_sales", len(good))
    log(con, "load etl_rejects", len(rejects))


def build_tank_and_aggs(con):
    con.executescript("""
        CREATE TABLE fact_tank_dips AS
            SELECT DATE(dip_date) AS date_key, station_id, product_code,
                   CAST(opening_dip_litres AS REAL) AS opening_litres, CAST(delivery_litres AS REAL) AS delivery_litres,
                   CAST(closing_dip_litres AS REAL) AS closing_dip_litres
            FROM stg_tank_dips;
        CREATE TABLE agg_daily_station_sales AS
            SELECT f.date_key, f.station_id, s.region, f.category,
                   COUNT(*) AS txn_lines, ROUND(SUM(f.qty),2) AS qty, ROUND(SUM(f.amount),2) AS net_amount
            FROM fact_sales f JOIN dim_station s ON s.station_id = f.station_id
            GROUP BY f.date_key, f.station_id, s.region, f.category;
    """)
    log(con, "build fact_tank_dips", con.execute("SELECT COUNT(*) FROM fact_tank_dips").fetchone()[0])
    log(con, "build agg_daily_station_sales", con.execute("SELECT COUNT(*) FROM agg_daily_station_sales").fetchone()[0])


def export_outputs(con, release):
    (ROOT / "output").mkdir(exist_ok=True)
    out = ROOT / "output" / f"daily_station_sales_r{release}.csv"
    cur = con.execute("SELECT * FROM agg_daily_station_sales ORDER BY date_key, station_id, category")
    with open(out, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow([d[0] for d in cur.description])
        w.writerows(cur)
    log(con, f"export {out.name}", con.execute("SELECT COUNT(*) FROM agg_daily_station_sales").fetchone()[0])

    model = {
        "release": release,
        "refreshed_at": dt.datetime.now().isoformat(timespec="seconds"),
        "stations": [list(r) for r in con.execute("SELECT station_id, station_name, city, region FROM dim_station")],
        "products": [list(r) for r in con.execute("SELECT product_code, product_name, category, unit FROM dim_product")],
        "fact_cols": ["txn_id", "date_key", "station_id", "product_code", "qty", "amount", "txn_type",
                      "payment_method", "loyalty_id"],
        "fact": [list(r) for r in con.execute("""SELECT txn_id, date_key, station_id, product_code, qty, amount,
                    txn_type, payment_method, loyalty_id FROM fact_sales""")],
    }
    (ROOT / "dashboard" / "data.js").write_text("window.SALES_MODEL = " + json.dumps(model, separators=(",", ":")) + ";\n")
    log(con, "export dashboard/data.js", len(model["fact"]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--release", choices=["1.0", "1.1"], required=True)
    release = ap.parse_args().release
    wh = ROOT / "warehouse"
    wh.mkdir(exist_ok=True)
    db = wh / "energy_dw.db"
    db.unlink(missing_ok=True)
    print(f"Northstar Retail ETL - release {release}")
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE etl_run_log (step TEXT, row_count INT, logged_at TEXT)")
    load_staging(con)
    build_dims(con)
    transform(con, release)
    build_tank_and_aggs(con)
    con.commit()
    export_outputs(con, release)
    con.commit()
    con.close()
    shutil.copy(db, wh / f"energy_dw_r{release}.db")
    print(f"Done. Warehouse: {db}  (copy: energy_dw_r{release}.db)")


if __name__ == "__main__":
    main()
