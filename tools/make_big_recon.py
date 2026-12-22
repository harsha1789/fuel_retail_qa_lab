"""
Builds a LARGE reconciliation dataset for practising scalable techniques (Lab 12).

    python3 tools/make_big_recon.py              # ~1.2M rows per side (~300 MB), ~30-60 s
    python3 tools/make_big_recon.py --markets 100   # ~2.4M rows per side

Scenario: the group runs the same POS platform in N "markets". A migration copied every market's
transactions from the OLD platform (src_txn) to the NEW cloud platform (tgt_txn).
The migration team says "row counts match within a few rows, totals match to the rupee - sign off?"
Somewhere in tgt_txn a handful of records are wrong. Find EVERY one of them, fast.

Output: warehouse/big_recon.db  (tables src_txn, tgt_txn)
Answer: solutions/big_recon_answers.json  (don't open until you've finished Lab 12)
"""
import argparse
import json
import random
import sqlite3
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--markets", type=int, default=50)
markets = ap.parse_args().markets

base_db = ROOT / "warehouse" / "energy_dw.db"
if not base_db.exists():
    raise SystemExit("Run python3 pipeline/etl.py --release 1.0 first")
db = ROOT / "warehouse" / "big_recon.db"
db.unlink(missing_ok=True)
t0 = time.time()
con = sqlite3.connect(db)
con.execute(f"ATTACH DATABASE '{base_db}' AS base")
rnd = random.Random(7)

# clean, de-duplicated canonical transactions from both feeds
con.executescript("""
CREATE TEMP TABLE seed AS
SELECT txn_id, SUBSTR(txn_ts,1,10) AS date_key, station_id, UPPER(TRIM(product_code)) AS product_code,
       ROUND(CAST(qty AS REAL),2) AS qty, ROUND(CAST(amount AS REAL),2) AS amount, txn_type,
       UPPER(TRIM(payment_method)) AS payment_method
FROM (SELECT DISTINCT * FROM base.stg_pos_feed_a)
WHERE SUBSTR(txn_ts,1,4) = '2026' AND TRIM(product_code) <> '' AND station_id <> 'ST099'
UNION ALL
SELECT TransactionNo, SUBSTR(TxnDateTime,7,4)||'-'||SUBSTR(TxnDateTime,4,2)||'-'||SUBSTR(TxnDateTime,1,2),
       SiteCode, UPPER(TRIM(ItemCode)), ROUND(CAST(Quantity AS REAL),2), ROUND(CAST(LineAmount AS REAL),2), Type,
       UPPER(TRIM(PayMode))
FROM (SELECT DISTINCT * FROM base.stg_pos_feed_b);
""")
con.execute("CREATE TEMP TABLE mk (market_id TEXT)")
con.executemany("INSERT INTO mk VALUES (?)", [(f"M{i:03d}",) for i in range(1, markets + 1)])
con.executescript("""
CREATE TABLE src_txn (txn_id TEXT, market_id TEXT, date_key TEXT, station_id TEXT, product_code TEXT,
                      qty REAL, amount REAL, txn_type TEXT, payment_method TEXT);
INSERT INTO src_txn
SELECT mk.market_id || '-' || s.txn_id, mk.market_id, s.date_key, s.station_id, s.product_code,
       s.qty, s.amount, s.txn_type, s.payment_method
FROM mk CROSS JOIN seed s;
CREATE TABLE tgt_txn AS SELECT * FROM src_txn;
""")
n = con.execute("SELECT COUNT(*) FROM src_txn").fetchone()[0]
print(f"src_txn rows: {n:,}")

max_rowid = con.execute("SELECT MAX(rowid) FROM tgt_txn").fetchone()[0]
picked = set()


def pick(k):
    out = []
    while len(out) < k:
        r = rnd.randint(1, max_rowid)
        if r not in picked:
            picked.add(r)
            out.append(r)
    return out


def ids(rowids):
    return [con.execute("SELECT txn_id FROM tgt_txn WHERE rowid=?", (r,)).fetchone()[0] for r in rowids]


answers = {}
# 1) rows lost in migration
r = pick(37); answers["missing_in_target"] = ids(r)
con.executemany("DELETE FROM tgt_txn WHERE rowid=?", [(x,) for x in r])
# 2) amount changed by one paisa (sum moves by only 0.50 - invisible on a dashboard)
r = pick(50); answers["amount_off_by_0.01"] = ids(r)
con.executemany("UPDATE tgt_txn SET amount = ROUND(amount + 0.01, 2) WHERE rowid=?", [(x,) for x in r])
# 3) payment method lost
r = pick(12); answers["payment_method_nulled"] = ids(r)
con.executemany("UPDATE tgt_txn SET payment_method = NULL WHERE rowid=?", [(x,) for x in r])
# 4) date shifted by a day (time-zone conversion bug)
r = pick(9); answers["date_shifted_plus_1_day"] = ids(r)
con.executemany("UPDATE tgt_txn SET date_key = DATE(date_key, '+1 day') WHERE rowid=?", [(x,) for x in r])
# 5) amounts swapped between two rows of the same market (count AND sum unchanged!)
swaps = []
for _ in range(10):
    a = pick(1)[0]
    mkt = con.execute("SELECT market_id, amount FROM tgt_txn WHERE rowid=?", (a,)).fetchone()
    b = next(c[0] for c in con.execute(
        "SELECT rowid FROM tgt_txn WHERE market_id=? AND amount<>? AND rowid BETWEEN ? AND ?",
        (mkt[0], mkt[1], a + 1, a + 500)) if c[0] not in picked)
    picked.add(b)
    swaps.append(ids([a, b]))
    va = con.execute("SELECT amount FROM tgt_txn WHERE rowid=?", (a,)).fetchone()[0]
    vb = con.execute("SELECT amount FROM tgt_txn WHERE rowid=?", (b,)).fetchone()[0]
    con.execute("UPDATE tgt_txn SET amount=? WHERE rowid=?", (vb, a))
    con.execute("UPDATE tgt_txn SET amount=? WHERE rowid=?", (va, b))
answers["amount_swapped_pairs"] = swaps
# 6) rows that never existed in the source (25 extra) - copies with new ids, so totals drift a bit
r = pick(25)
extra = []
for x in r:
    row = list(con.execute("SELECT * FROM tgt_txn WHERE rowid=?", (x,)).fetchone())
    row[0] = row[0] + "X"
    extra.append(row[0])
    con.execute("INSERT INTO tgt_txn VALUES (?,?,?,?,?,?,?,?,?)", row)
answers["extra_in_target"] = extra

con.execute("CREATE INDEX ix_src_txn_id ON src_txn (txn_id)")
con.execute("CREATE INDEX ix_tgt_txn_id ON tgt_txn (txn_id)")
con.commit()
total = sum(len(v) if k != "amount_swapped_pairs" else 2 * len(v) for k, v in answers.items())
answers["_summary"] = {"rows_per_side_approx": n, "total_bad_target_records": total,
                       "counts": {k: (len(v) if k != "amount_swapped_pairs" else f"{len(v)} pairs")
                                  for k, v in answers.items() if not k.startswith("_")}}
(ROOT / "solutions" / "big_recon_answers.json").write_text(json.dumps(answers, indent=1))
con.execute("DETACH DATABASE base")
con.execute("VACUUM")
con.close()
print(f"tgt_txn built with hidden defects. {db}  ({db.stat().st_size / 1e6:.0f} MB, {time.time() - t0:.0f}s)")
print("Now: python3 tools/run_sql.py --db warehouse/big_recon.db sql/lab08_big_data_recon.sql")
