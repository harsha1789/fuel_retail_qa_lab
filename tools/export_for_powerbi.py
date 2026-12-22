"""
Exports the warehouse tables to CSV so you can build the REAL report in Power BI Desktop
(Windows / a Windows VM / your office laptop) and practise validating DAX measures.

    python3 tools/export_for_powerbi.py          -> output/powerbi/*.csv
Power BI Desktop: Get Data > Text/CSV for each file, then in Model view create the relationships
fact_sales[station_id] -> dim_station, [product_code] -> dim_product, [date_key] -> dim_date,
[loyalty_id] -> dim_loyalty.
"""
import csv
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
out = ROOT / "output" / "powerbi"
out.mkdir(parents=True, exist_ok=True)
con = sqlite3.connect(ROOT / "warehouse" / "energy_dw.db")
for t in ["fact_sales", "dim_station", "dim_product", "dim_loyalty", "dim_date", "fact_tank_dips"]:
    cur = con.execute(f"SELECT * FROM {t}")
    with open(out / f"{t}.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow([d[0] for d in cur.description])
        w.writerows(cur)
    print(f"exported {t}")
print(f"-> {out}")
