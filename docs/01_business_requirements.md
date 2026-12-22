# Business Requirements: Retail Sales Data Platform (v1.0)

**Company:** Northstar Energy (fictional), a fuel retailer with 40 stations across India
**Product owner:** Retail Finance & Network Performance
**Scope:** Load point-of-sale (POS) transactions from two POS systems into the sales data warehouse, publish a daily station sales file to Finance, and feed the Retail Sales dashboard (Power BI).

---

## 1. Source systems

| Source | File | Used by | Notes |
|---|---|---|---|
| POS Feed A (modern POS) | `pos_feed_a_transactions.csv` | North, East, West regions | ISO timestamps `YYYY-MM-DDTHH:MM:SS` |
| POS Feed B (legacy POS) | `pos_feed_b_transactions.csv` | South region | Different column names; timestamps `DD/MM/YYYY HH:MM:SS`; Title-case payment mode |
| Station master | `stations.csv` | | 40 stations |
| Product master | `products.csv` | | Fuel (litres), Lubricants & Shop (each) |
| Loyalty members | `loyalty_members.csv` | | Loyalty programme members |
| Tank dips | `tank_dips.csv` | | Daily physical tank readings per station and fuel grade |

### Feed B → canonical column mapping
| Feed B | Canonical |
|---|---|
| TransactionNo | txn_id |
| TxnDateTime (DD/MM/YYYY) | txn_ts |
| SiteCode | station_id |
| ItemCode | product_code |
| Quantity | qty |
| Price | unit_price |
| LineAmount | amount |
| Type | txn_type |
| PayMode | payment_method |
| LoyaltyNo | loyalty_id |

## 2. Data quality and transformation rules

| ID | Rule | Action if broken |
|---|---|---|
| BR-01 | `txn_id` is unique. POS systems sometimes re-send the same record, and an exact re-send must be loaded once. Two **different** transactions can share the same station and second (several pumps run at once). | Keep one copy |
| BR-02 | `station_id` must exist in the station master | Reject `UNKNOWN_STATION` |
| BR-03 | `product_code` must be present and exist in the product master **after trimming spaces and converting to upper case** | Reject `MISSING_PRODUCT` |
| BR-04 | Transaction date must fall within the reporting period 2026-09-01 to 2026-11-30 | Reject `OUT_OF_PERIOD` |
| BR-05 | `amount` = `qty` × `unit_price` (tolerance ±0.05) | Reject `AMOUNT_MISMATCH` |
| BR-06 | SALE rows must have qty > 0. REFUND rows have negative qty and amount and **must be loaded** (they reduce net revenue). | Reject `INVALID_QTY` |
| BR-07 | Fuel `unit_price` must be > 0 and within ±20% of list price | Reject `INVALID_PRICE` |
| BR-08 | `loyalty_id` that is not in the loyalty master: **keep the transaction**, set loyalty_id to NULL | Fix, no reject |
| BR-09 | All text attributes are trimmed; codes are upper case | Fix |
| BR-10 | Amounts are stored to 2 decimal places, with no truncation | |
| BR-11 | `payment_method` is one of CARD, UPI, CASH, FLEET (Feed B values are Title-case and must be mapped) | |
| BR-12 | Every rejected record is written to `etl_rejects` with a reason. **No record may be dropped silently.** Source rows = loaded rows + rejected rows + duplicates removed. | |

## 3. Outputs

1. **Warehouse:** `fact_sales`, `dim_station`, `dim_product`, `dim_loyalty`, `dim_date`, `fact_tank_dips`, `etl_rejects`.
2. **Daily station sales file** for Finance, `output/daily_station_sales_r<release>.csv`. Columns, in order: `date_key, station_id, region, category, txn_lines, qty, net_amount`, with one row per date, station and category. Totals must equal the warehouse.
3. **Retail Sales dashboard** (`dashboard/index.html`, standing in for Power BI).

## 4. Wet-stock (tank) reconciliation

For each station, fuel grade and day:

```
book closing  = opening dip + deliveries − net litres sold (sales − refunds)
variance      = physical closing dip − book closing
BREACH        if |variance| > 0.5% × (opening dip + deliveries)
```

Each breach is investigated by Operations as a possible leak, theft or meter fault. A false breach caused by bad data wastes a site visit, and a breach hidden by bad data is a safety and environmental risk.

## 5. Dashboard measure definitions (source of truth for BI testing)

| Measure / visual | Definition |
|---|---|
| Net Revenue | Sum of `amount` over all valid rows (sales + refunds) |
| Transactions | Count of rows where `txn_type = 'SALE'` |
| Avg Transaction Value (ATV) | Net Revenue ÷ Transactions |
| Fuel Volume (L) | Sum of `qty` **for category FUEL only** (net of refunds) |
| MoM Revenue % | (Current month − Previous month) ÷ Previous month × 100. With no month selected: latest month vs the month before. |
| Unique Customers | Distinct count of loyalty_id (members only) |
| Net Revenue by Month / Region / Payment Method | Net Revenue split by that attribute. Region values must be clean (exactly 4 regions). |
| Top 5 Stations by Net Revenue | The 5 stations with the highest Net Revenue, in descending order |
| Slicers | Month, Region and Category must filter **every** visual consistently |

## 6. Non-functional requirements
- The ETL must be re-runnable, and each run fully rebuilds the warehouse.
- The dashboard footer shows the model release, refresh time and row counts.
