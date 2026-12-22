"""
ANSWER KEY GENERATOR - try the labs yourself before running this!

Independently applies the business rules (docs/01_business_requirements.md) to the raw
source files and computes the CORRECT expected results, then compares them with each
release's warehouse.

    python3 solutions/compute_truth.py     ->  writes solutions/answer_key.md
"""
import csv
import datetime as dt
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "source"


def rd(n):
    with open(SRC / n, newline="") as f:
        return list(csv.DictReader(f))


stations = {r["station_id"]: {**r, "region": r["region"].strip()} for r in rd("stations.csv")}
products = {r["product_code"].strip().upper(): r for r in rd("products.csv")}
members = {r["loyalty_id"] for r in rd("loyalty_members.csv")}

raw = []
for r in rd("pos_feed_a_transactions.csv"):
    raw.append(dict(txn_id=r["txn_id"], ts=dt.datetime.strptime(r["txn_ts"], "%Y-%m-%dT%H:%M:%S"), src="FEED_A",
                    station_id=r["station_id"].strip(), code=r["product_code"].strip().upper(), qty=float(r["qty"]),
                    price=float(r["unit_price"]), amount=float(r["amount"]), type=r["txn_type"].strip().upper(),
                    pay=r["payment_method"].strip().upper(), loyalty=r["loyalty_id"].strip()))
for r in rd("pos_feed_b_transactions.csv"):
    raw.append(dict(txn_id=r["TransactionNo"], ts=dt.datetime.strptime(r["TxnDateTime"], "%d/%m/%Y %H:%M:%S"),
                    src="FEED_B", station_id=r["SiteCode"].strip(), code=r["ItemCode"].strip().upper(),
                    qty=float(r["Quantity"]), price=float(r["Price"]), amount=float(r["LineAmount"]),
                    type=r["Type"].strip().upper(), pay=r["PayMode"].strip().upper(), loyalty=r["LoyaltyNo"].strip()))

source_rows = len(raw)
# BR-01 exact duplicates by txn_id
seen, rows, dup = set(), [], 0
for r in raw:
    if r["txn_id"] in seen:
        dup += 1
        continue
    seen.add(r["txn_id"])
    rows.append(r)

unknown_loyalty = sum(1 for r in rows if r["loyalty"] and r["loyalty"] not in members)
valid, rejects = [], Counter()
for r in rows:
    if r["station_id"] not in stations:
        rejects["UNKNOWN_STATION"] += 1
    elif not r["code"] or r["code"] not in products:
        rejects["MISSING_PRODUCT"] += 1
    elif not (dt.date(2026, 9, 1) <= r["ts"].date() <= dt.date(2026, 11, 30)):
        rejects["OUT_OF_PERIOD"] += 1
    elif r["type"] == "SALE" and r["qty"] <= 0:
        rejects["INVALID_QTY"] += 1
    elif r["price"] <= 0:
        rejects["INVALID_PRICE"] += 1
    elif abs(r["amount"] - r["qty"] * r["price"]) > 0.05:
        rejects["AMOUNT_MISMATCH"] += 1
    else:
        r["loyalty"] = r["loyalty"] if r["loyalty"] in members else None
        valid.append(r)

cat = lambda r: products[r["code"]]["category"]
sales = [r for r in valid if r["type"] == "SALE"]
net_rev = sum(r["amount"] for r in valid)
by_month = defaultdict(float)
by_region = defaultdict(float)
by_pay = defaultdict(float)
by_station = defaultdict(float)
for r in valid:
    by_month[r["ts"].strftime("%Y-%m")] += r["amount"]
    by_region[stations[r["station_id"]]["region"]] += r["amount"]
    by_pay[r["pay"]] += r["amount"]
    by_station[r["station_id"]] += r["amount"]
fuel_litres = sum(r["qty"] for r in valid if cat(r) == "FUEL")
atv = net_rev / len(sales)
mom = (by_month["2026-11"] - by_month["2026-10"]) / by_month["2026-10"] * 100
top5 = sorted(by_station.items(), key=lambda kv: -kv[1])[:5]
same_ts = Counter((r["station_id"], r["ts"]) for r in valid)
same_ts_extra = sum(c - 1 for c in same_ts.values() if c > 1)

# tank reconciliation
net_l = defaultdict(float)
for r in valid:
    if cat(r) == "FUEL":
        net_l[(r["station_id"], r["code"], r["ts"].date().isoformat())] += r["qty"]
breaches = []
for d in rd("tank_dips.csv"):
    o, dl, c = float(d["opening_dip_litres"]), float(d["delivery_litres"]), float(d["closing_dip_litres"])
    book = o + dl - net_l[(d["station_id"], d["product_code"], d["dip_date"])]
    var = c - book
    if abs(var) > 0.005 * (o + dl):
        breaches.append((d["dip_date"], d["station_id"], d["product_code"], round(book, 1), c, round(var, 1),
                         round(var / (o + dl) * 100, 2)))

# ------------------------------------------------------------------- compare with each release
def release_stats(rel):
    p = ROOT / "warehouse" / f"energy_dw_r{rel}.db"
    if not p.exists():
        return None
    con = sqlite3.connect(p)
    q = lambda s: con.execute(s).fetchall()
    return {
        "fact rows": q("SELECT COUNT(*) FROM fact_sales")[0][0],
        "distinct txn_id": q("SELECT COUNT(DISTINCT txn_id) FROM fact_sales")[0][0],
        "reject rows": q("SELECT COUNT(*) FROM etl_rejects")[0][0],
        "net revenue": round(q("SELECT SUM(amount) FROM fact_sales")[0][0], 2),
        "refund rows": q("SELECT COUNT(*) FROM fact_sales WHERE txn_type='REFUND'")[0][0],
        "FEED_B rows": q("SELECT COUNT(*) FROM fact_sales WHERE source_system='FEED_B'")[0][0],
        "NULL payment rows": q("SELECT COUNT(*) FROM fact_sales WHERE payment_method IS NULL")[0][0],
        "reject reasons": dict(q("SELECT reject_reason, COUNT(*) FROM etl_rejects GROUP BY 1")),
    }


expected = {"fact rows": len(valid), "distinct txn_id": len(valid), "reject rows": sum(rejects.values()),
            "net revenue": round(net_rev, 2), "refund rows": sum(1 for r in valid if r["type"] == "REFUND"),
            "FEED_B rows": sum(1 for r in valid if r["src"] == "FEED_B"), "NULL payment rows": 0,
            "reject reasons": dict(rejects)}

L = []
w = L.append
w("# Answer Key - Fuel Retail QA Lab\n\n> Generated by `solutions/compute_truth.py`. Try the labs before reading this.\n")
w("## 1. Expected results (correct per business rules)\n")
w(f"| Check | Expected |\n|---|---|\n| Source rows (feed A + feed B) | {source_rows:,} |\n"
  f"| Exact duplicate rows (BR-01) | {dup} |\n| Rows after de-dup | {len(rows):,} |\n"
  f"| Rejected rows (BR-02..07) | {sum(rejects.values())} |\n| **Valid rows to load into fact_sales** | **{len(valid):,}** |\n"
  f"| SALE rows / REFUND rows | {len(sales):,} / {len(valid) - len(sales)} |\n"
  f"| Rows with unknown loyalty_id (keep row, NULL the id - BR-08) | {unknown_loyalty} |\n"
  f"| Legit distinct txns sharing station+timestamp (must NOT be de-duped) | {same_ts_extra} |\n")
w("Reject reasons: " + ", ".join(f"`{k}`={v}" for k, v in sorted(rejects.items())) + "\n")
w("## 2. Expected dashboard values (no slicers)\n")
w(f"| Measure | Expected |\n|---|---|\n| Net Revenue | ₹{net_rev:,.2f} |\n| Transactions (SALE count) | {len(sales):,} |\n"
  f"| Avg Transaction Value | ₹{atv:,.2f} |\n| Fuel Volume (litres, net) | {fuel_litres:,.2f} |\n"
  f"| MoM Revenue % (Nov vs Oct) | {mom:+.2f}% |\n")
w("\n**Net revenue by month**\n\n| Month | Net revenue |\n|---|---|\n" + "".join(f"| {k} | ₹{v:,.2f} |\n" for k, v in sorted(by_month.items())))
w("\n**Net revenue by region**\n\n| Region | Net revenue |\n|---|---|\n" + "".join(f"| {k} | ₹{v:,.2f} |\n" for k, v in sorted(by_region.items())))
w("\n**Net revenue by payment method**\n\n| Payment | Net revenue |\n|---|---|\n" + "".join(f"| {k} | ₹{v:,.2f} |\n" for k, v in sorted(by_pay.items())))
w("\n**Top 5 stations by net revenue**\n\n| Station | Net revenue |\n|---|---|\n" + "".join(f"| {k} | ₹{v:,.2f} |\n" for k, v in top5))
w("\n## 3. Tank stock reconciliation breaches (|variance| > 0.5% of opening + delivery)\n")
w("| Date | Station | Product | Book closing | Dip closing | Variance L | Variance % |\n|---|---|---|---|---|---|---|\n")
w("".join(f"| {' | '.join(map(str, b))} |\n" for b in breaches))
w(f"\n{len(breaches)} genuine breaches (possible leak / theft / meter fault). Any other breach you see comes from bad fact data.\n")

w("\n## 4. Release comparison (actual vs expected)\n")
w("| Metric | Expected | Release 1.0 | Release 1.1 |\n|---|---|---|---|\n")
s10, s11 = release_stats("1.0"), release_stats("1.1")
for k in expected:
    a = s10[k] if s10 else "-"
    b = s11[k] if s11 else "-"
    w(f"| {k} | {expected[k]} | {a} | {b} |\n")

w("""
## 5. Planted defects (what a strong tester should find)

### ETL / data defects
| ID | Defect | 1.0 | 1.1 | How you catch it |
|---|---|---|---|---|
| ETL-01 | Exact duplicate POS rows loaded (no de-dup on txn_id) | Open | Fixed (but see ETL-09) | `GROUP BY txn_id HAVING COUNT(*)>1` on fact |
| ETL-02 | REFUND rows silently dropped, not in rejects - net revenue overstated | Open | Fixed | Source-to-target row count recon; count by txn_type |
| ETL-03 | Feed B (South) dates parsed as MM/DD - most rows rejected as BAD_DATE/OUT_OF_PERIOD, some loaded with wrong date | Open | Fixed | Region totals; South nearly empty; compare stg vs fact dates |
| ETL-04 | Feed B lubricant codes with lower-case/spaces silently dropped (inner join, no reject) | Open | **Open** | Recon: source = fact + rejects fails; count LUB rows by source |
| ETL-05 | Amount truncated to whole rupees (CAST to int) | Open | Fixed | SUM(amount) stg vs fact; `amount <> ROUND(amount,0)` |
| ETL-06 | AMOUNT_MISMATCH rule (BR-05) not implemented - 7 bad rows loaded | Open | **Masked** - the 7 rows happen to share station+second with a real txn, so ETL-09's wrong de-dup drops them silently. BR-05 check passes but the rule is still missing (and they are not in etl_rejects) | `ABS(amount - qty*unit_price) > 0.05` on fact; on 1.1 check etl_rejects has no AMOUNT_MISMATCH |
| ETL-07 | Unknown loyalty ids not set to NULL (BR-08) | Open | **Open** | LEFT JOIN fact to dim_loyalty where dim is NULL |
| ETL-08 | Region 'West ' with trailing space not trimmed in dim_station (BR-09) | Open | **Open** | `SELECT DISTINCT region, LENGTH(region)`; 2 "West" in slicer |
| ETL-09 | **REGRESSION**: de-dup key changed to station_id+timestamp - legitimate distinct transactions dropped | n/a | **New** | Compare r1.0 vs r1.1 txn_id sets; same-second txns |
| ETL-10 | **REGRESSION**: payment mapping expects 'FLEET CARD' - all FLEET payments become NULL | n/a | **New** | `WHERE payment_method IS NULL`; '(Blank)' in payment visual |

### Dashboard ("Power BI") defects - same in both releases
| ID | Defect | How you catch it |
|---|---|---|
| BI-01 | Avg Transaction Value divides by DISTINCTCOUNT(loyalty_id) instead of count of SALE transactions | Recompute in SQL; ATV is far too high (~1,500 members vs ~23.7k sales) |
| BI-02 | MoM % formula inverted: (Prev - Curr) / Curr | Compute (Nov-Oct)/Oct in SQL; sign/magnitude differ |
| BI-03 | "Top 5 stations by Net Revenue" is actually sorted by litres | SQL top 5 by SUM(amount) gives a different list |
| BI-04 | "Fuel Volume (L)" sums qty of ALL products (lubricant/shop units mixed with litres) | Filter category='FUEL' in SQL |
| BI-05 | Region slicer shows two "West" entries; selecting West misses ST034 | Consequence of ETL-08 |
""")
(ROOT / "solutions" / "answer_key.md").write_text("".join(L))
print("".join(L))
