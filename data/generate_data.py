"""
Generates the SOURCE data for the Fuel Retail QA Lab (fictional company: "Northstar Energy").

Deterministic (seed 42) so everyone gets the same numbers.
The data deliberately contains real-world data-quality problems. Your job as the
Testing Analyst is to find them - the business rules are in docs/01_business_requirements.md.

    python3 data/generate_data.py
"""
import csv
import datetime as dt
import random
from collections import defaultdict
from pathlib import Path

random.seed(42)
OUT = Path(__file__).resolve().parent / "source"
OUT.mkdir(parents=True, exist_ok=True)

START = dt.date(2026, 9, 1)
END = dt.date(2026, 11, 30)
DAYS = [(START + dt.timedelta(d)) for d in range((END - START).days + 1)]

# ---------------------------------------------------------------- stations
REGIONS = {
    "North": [("Delhi", "DL"), ("Gurugram", "HR"), ("Noida", "UP"), ("Chandigarh", "CH"), ("Jaipur", "RJ")],
    "South": [("Bengaluru", "KA"), ("Chennai", "TN"), ("Hyderabad", "TS"), ("Kochi", "KL"), ("Mysuru", "KA")],
    "East": [("Kolkata", "WB"), ("Bhubaneswar", "OD"), ("Patna", "BR"), ("Guwahati", "AS"), ("Ranchi", "JH")],
    "West": [("Mumbai", "MH"), ("Pune", "MH"), ("Ahmedabad", "GJ"), ("Goa", "GA"), ("Surat", "GJ")],
}
stations = []
sid = 1
for region, cities in REGIONS.items():
    for i in range(10):
        city, state = cities[i % len(cities)]
        stations.append({
            "station_id": f"ST{sid:03d}",
            "station_name": f"Northstar {city} {['Ring Rd', 'Highway', 'Central', 'Airport Rd', 'Bypass'][i % 5]} {i // 5 + 1}",
            "city": city,
            "state": state,
            "region": region,
            "opened_date": (dt.date(2015, 1, 1) + dt.timedelta(days=random.randint(0, 3000))).isoformat(),
            "status": "ACTIVE",
        })
        sid += 1
# master-data defect: a trailing space in one region value
stations[33]["region"] = "West "

# ---------------------------------------------------------------- products
products = [
    ("FUEL-UNL95", "Unleaded 95", "FUEL", "L", 102.50),
    ("FUEL-PRM98", "Premium 98", "FUEL", "L", 114.90),
    ("FUEL-DSL", "Diesel", "FUEL", "L", 89.60),
    ("FUEL-PDSL", "Premium Diesel", "FUEL", "L", 96.40),
    ("LUB-HX5", "Engine Oil 10W-40 1L", "LUBRICANT", "EA", 520.00),
    ("LUB-HX7", "Engine Oil 5W-30 1L", "LUBRICANT", "EA", 690.00),
    ("LUB-HX8", "Synthetic Oil 5W-40 4L", "LUBRICANT", "EA", 3150.00),
    ("LUB-ADV", "Bike Engine Oil 1L", "LUBRICANT", "EA", 410.00),
    ("SHOP-COF", "Coffee", "SHOP", "EA", 120.00),
    ("SHOP-WTR", "Water 1L", "SHOP", "EA", 20.00),
    ("SHOP-SNK", "Snack Pack", "SHOP", "EA", 60.00),
    ("SHOP-WASH", "Car Wash", "SHOP", "EA", 350.00),
]
PRICE = {p[0]: p[4] for p in products}
CAT = {p[0]: p[2] for p in products}
FUELS = [p[0] for p in products if p[2] == "FUEL"]
LUBS = [p[0] for p in products if p[2] == "LUBRICANT"]
SHOPS = [p[0] for p in products if p[2] == "SHOP"]

# ---------------------------------------------------------------- loyalty
loyalty = []
for i in range(1, 1501):
    loyalty.append({
        "loyalty_id": f"LY{i:06d}",
        "tier": random.choices(["BLUE", "SILVER", "GOLD"], [70, 22, 8])[0],
        "join_date": (dt.date(2019, 1, 1) + dt.timedelta(days=random.randint(0, 2700))).isoformat(),
        "home_city": random.choice([c for cs in REGIONS.values() for c, _ in cs]),
    })
LOY_IDS = [l["loyalty_id"] for l in loyalty]

# station-level fuel price adjustment (state taxes) - within +/-3%
station_adj = {s["station_id"]: round(random.uniform(-0.03, 0.03), 4) for s in stations}


def unit_price(station_id, code):
    if CAT[code] == "FUEL":
        return round(PRICE[code] * (1 + station_adj[station_id]), 2)
    return PRICE[code]


def qty_for(code):
    if CAT[code] == "FUEL":
        return round(random.uniform(4, 55), 2)
    return random.randint(1, 3) if CAT[code] == "LUBRICANT" else random.randint(1, 4)


# ---------------------------------------------------------------- clean transactions
txn_seq = 1000000
clean = []  # canonical, valid rows


def new_txn(station_id, ts, code, ttype="SALE", qty=None):
    global txn_seq
    txn_seq += 1
    q = qty if qty is not None else qty_for(code)
    p = unit_price(station_id, code)
    return {
        "txn_id": f"T{txn_seq}",
        "ts": ts,
        "station_id": station_id,
        "product_code": code,
        "qty": q,
        "unit_price": p,
        "amount": round(q * p, 2),
        "txn_type": ttype,
        "payment_method": random.choices(["CARD", "UPI", "CASH", "FLEET"], [40, 35, 15, 10])[0],
        "loyalty_id": random.choice(LOY_IDS) if random.random() < 0.45 else "",
    }


for day in DAYS:
    for s in stations:
        for _ in range(random.randint(4, 9)):
            r = random.random()
            code = random.choice(FUELS) if r < 0.7 else (random.choice(LUBS) if r < 0.8 else random.choice(SHOPS))
            ts = dt.datetime.combine(day, dt.time(6)) + dt.timedelta(seconds=random.randint(0, 17 * 3600))
            t = new_txn(s["station_id"], ts, code)
            clean.append(t)
            if random.random() < 0.012:  # refund later the same day
                rq = -round(t["qty"] * random.choice([1, 0.5]), 2) if CAT[code] == "FUEL" else -1
                rts = min(ts + dt.timedelta(minutes=random.randint(5, 90)), dt.datetime.combine(day, dt.time(23, 59, 0)))
                rf = new_txn(s["station_id"], rts, code, "REFUND", rq)
                rf["payment_method"], rf["loyalty_id"] = t["payment_method"], t["loyalty_id"]
                clean.append(rf)

# legitimate distinct transactions that share station + timestamp (two pumps, same second)
for _ in range(30):
    base = random.choice([c for c in clean if c["txn_type"] == "SALE"])
    clean.append(new_txn(base["station_id"], base["ts"], random.choice(FUELS)))

# unknown loyalty ids on otherwise valid rows (rule: keep row, null the id)
for t in random.sample(clean, 10):
    t["loyalty_id"] = f"LY9{random.randint(10000, 99999)}"

# ---------------------------------------------------------------- tank dips (fuel stock reconciliation)
net_litres = defaultdict(float)
for t in clean:
    if CAT[t["product_code"]] == "FUEL":
        net_litres[(t["station_id"], t["product_code"], t["ts"].date())] += t["qty"]

leak_keys = set()
for _ in range(4):
    leak_keys.add((random.choice(stations)["station_id"], random.choice(FUELS), random.choice(DAYS[5:])))

dips = []
for s in stations:
    for f in FUELS:
        opening = round(random.uniform(8000, 15000), 1)
        for day in DAYS:
            delivery = 6000.0 if (opening < 9000 and random.random() < 0.5) else (4000.0 if random.random() < 0.04 else 0.0)
            sales = net_litres[(s["station_id"], f, day)]
            book = opening + delivery - sales
            base = opening + delivery
            if (s["station_id"], f, day) in leak_keys:
                closing = book - base * random.uniform(0.02, 0.035)
            else:
                closing = book + base * random.uniform(-0.001, 0.001)
            closing = round(closing, 1)
            dips.append({"dip_date": day.isoformat(), "station_id": s["station_id"], "product_code": f,
                         "opening_dip_litres": f"{opening:.1f}", "delivery_litres": f"{delivery:.1f}",
                         "closing_dip_litres": f"{closing:.1f}"})
            opening = closing

# ---------------------------------------------------------------- split feeds + inject dirty rows
south = {s["station_id"] for s in stations if s["region"].strip() == "South"}
feed_a = [dict(t) for t in clean if t["station_id"] not in south]
feed_b = [dict(t) for t in clean if t["station_id"] in south]

# feed B (legacy POS) sends lubricant codes in inconsistent case / with spaces
for t in feed_b:
    if CAT[t["product_code"]] == "LUBRICANT" and random.random() < 0.6:
        t["product_code"] = random.choice([t["product_code"].lower(), t["product_code"] + " ", " " + t["product_code"]])


def bad_from(feed, mutate):
    global txn_seq
    t = dict(random.choice([x for x in feed if x["txn_type"] == "SALE" and CAT.get(x["product_code"].strip().upper()) == "FUEL" and x["station_id"] != "ST099" and x["ts"].year == 2026]))
    txn_seq += 1
    t["txn_id"] = f"T{txn_seq}"
    mutate(t)
    feed.append(t)


for _ in range(6):   # SALE with negative quantity
    bad_from(feed_a, lambda t: t.update(qty=-t["qty"], amount=round(-t["qty"] * t["unit_price"], 2)))
for _ in range(8):   # station not in master
    bad_from(feed_a, lambda t: t.update(station_id="ST099"))
for _ in range(5):   # missing product
    bad_from(feed_a, lambda t: t.update(product_code=""))
for _ in range(7):   # amount does not equal qty * price
    bad_from(feed_a, lambda t: t.update(amount=round(t["amount"] + random.choice([50, 100, 250]), 2)))
for _ in range(4):   # outside the reporting period
    bad_from(feed_a, lambda t: t.update(ts=t["ts"].replace(year=2027)))
for _ in range(3):   # zero fuel price
    bad_from(feed_a, lambda t: t.update(unit_price=0.0, amount=0.0))

feed_a += [dict(t) for t in random.sample(feed_a[:-33], 25)]   # exact duplicate rows
feed_b += [dict(t) for t in random.sample(feed_b, 10)]

feed_a.sort(key=lambda t: t["ts"])
feed_b.sort(key=lambda t: t["ts"])

# ---------------------------------------------------------------- write files
def write(name, rows, cols):
    with open(OUT / name, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


write("stations.csv", stations, list(stations[0].keys()))
write("products.csv", [dict(zip(["product_code", "product_name", "category", "unit", "list_price"], p)) for p in products],
      ["product_code", "product_name", "category", "unit", "list_price"])
write("loyalty_members.csv", loyalty, list(loyalty[0].keys()))
write("tank_dips.csv", dips, list(dips[0].keys()))

# Feed A: modern POS (ISO timestamps)
write("pos_feed_a_transactions.csv", [{
    "txn_id": t["txn_id"], "txn_ts": t["ts"].strftime("%Y-%m-%dT%H:%M:%S"), "station_id": t["station_id"],
    "product_code": t["product_code"], "qty": f"{t['qty']:.2f}" if isinstance(t["qty"], float) else t["qty"],
    "unit_price": f"{t['unit_price']:.2f}", "amount": f"{t['amount']:.2f}", "txn_type": t["txn_type"],
    "payment_method": t["payment_method"], "loyalty_id": t["loyalty_id"]} for t in feed_a],
    ["txn_id", "txn_ts", "station_id", "product_code", "qty", "unit_price", "amount", "txn_type", "payment_method", "loyalty_id"])

# Feed B: legacy POS used by South region - different column names, DD/MM/YYYY dates, Title-case payment
write("pos_feed_b_transactions.csv", [{
    "TransactionNo": t["txn_id"], "TxnDateTime": t["ts"].strftime("%d/%m/%Y %H:%M:%S"), "SiteCode": t["station_id"],
    "ItemCode": t["product_code"], "Quantity": f"{t['qty']:.2f}" if isinstance(t["qty"], float) else t["qty"],
    "Price": f"{t['unit_price']:.2f}", "LineAmount": f"{t['amount']:.2f}", "Type": t["txn_type"],
    "PayMode": t["payment_method"].title(), "LoyaltyNo": t["loyalty_id"]} for t in feed_b],
    ["TransactionNo", "TxnDateTime", "SiteCode", "ItemCode", "Quantity", "Price", "LineAmount", "Type", "PayMode", "LoyaltyNo"])

print(f"Feed A rows: {len(feed_a)}  Feed B rows: {len(feed_b)}  Tank dips: {len(dips)}  -> {OUT}")
