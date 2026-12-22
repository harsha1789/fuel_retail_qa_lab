-- =====================================================================
-- SOLUTIONS to the TODOs in sql/lab01..lab06   (try first, then compare!)
-- python3 tools/run_sql.py solutions/sql_solutions.sql
-- =====================================================================

-- ---------- LAB 1 ----------
-- 1.3 duplicates in feed B
SELECT TransactionNo, COUNT(*) FROM stg_pos_feed_b GROUP BY 1 HAVING COUNT(*) > 1 LIMIT 10;
-- 1.6 domain values in feed B  (Title-case PayMode: 'Card','Fleet'...)
SELECT Type, PayMode, COUNT(*) FROM stg_pos_feed_b GROUP BY 1, 2;
-- 1.7 item codes with case / whitespace problems
SELECT '[' || ItemCode || ']' AS code, LENGTH(ItemCode) AS len, COUNT(*) FROM stg_pos_feed_b
WHERE ItemCode NOT IN (SELECT product_code FROM stg_products) GROUP BY 1, 2;
-- 1.9 ISO conversion of DD/MM/YYYY
SELECT MIN(iso), MAX(iso) FROM (
  SELECT SUBSTR(TxnDateTime,7,4) || '-' || SUBSTR(TxnDateTime,4,2) || '-' || SUBSTR(TxnDateTime,1,2) AS iso
  FROM stg_pos_feed_b);
-- 1.11 unknown loyalty ids
SELECT a.loyalty_id, COUNT(*) FROM stg_pos_feed_a a LEFT JOIN stg_loyalty_members m ON m.loyalty_id = a.loyalty_id
WHERE TRIM(a.loyalty_id) <> '' AND m.loyalty_id IS NULL GROUP BY 1;
-- 1.12 region with trailing space
SELECT '[' || region || ']' AS region, LENGTH(region) AS len, COUNT(*) FROM stg_stations GROUP BY region;

-- ---------- LAB 2 ----------
-- 2.4 missing feed B records (lubricant codes not matching dim_product)
SELECT b.Type, '[' || b.ItemCode || ']' AS item, COUNT(*) AS missing_rows
FROM (SELECT DISTINCT TransactionNo, Type, ItemCode FROM stg_pos_feed_b) b
LEFT JOIN fact_sales f  ON f.txn_id = b.TransactionNo
LEFT JOIN etl_rejects r ON r.txn_id = b.TransactionNo
WHERE f.txn_id IS NULL AND r.txn_id IS NULL GROUP BY 1, 2 ORDER BY 3 DESC;
-- 2.7 amount differences (release 1.0: truncated to whole rupees)
SELECT f.txn_id, a.amount AS src, f.amount AS tgt FROM fact_sales f
JOIN (SELECT DISTINCT txn_id, amount FROM stg_pos_feed_a) a ON a.txn_id = f.txn_id
WHERE ABS(CAST(a.amount AS REAL) - f.amount) > 0.001 LIMIT 10;
-- 2.8 feed B date mismatch
SELECT f.txn_id, b.TxnDateTime, f.date_key FROM fact_sales f
JOIN stg_pos_feed_b b ON b.TransactionNo = f.txn_id
WHERE f.date_key <> SUBSTR(b.TxnDateTime,7,4) || '-' || SUBSTR(b.TxnDateTime,4,2) || '-' || SUBSTR(b.TxnDateTime,1,2)
LIMIT 10;
-- 2.9 payment domain
SELECT COALESCE(payment_method, '<NULL>'), COUNT(*) FROM fact_sales GROUP BY 1;
-- 2.10 aggregate vs recomputed (both directions)
WITH fresh AS (
  SELECT f.date_key, f.station_id, s.region, f.category, COUNT(*) AS txn_lines,
         ROUND(SUM(f.qty),2) AS qty, ROUND(SUM(f.amount),2) AS net_amount
  FROM fact_sales f JOIN dim_station s USING (station_id) GROUP BY 1,2,3,4)
SELECT 'only_in_agg' AS side, * FROM (SELECT * FROM agg_daily_station_sales EXCEPT SELECT * FROM fresh)
UNION ALL
SELECT 'only_in_fresh', * FROM (SELECT * FROM fresh EXCEPT SELECT * FROM agg_daily_station_sales);

-- ---------- LAB 3 ----------
-- BR-03
SELECT f.product_code, COUNT(*) FROM fact_sales f LEFT JOIN dim_product p USING (product_code) WHERE p.product_code IS NULL GROUP BY 1;
-- BR-04
SELECT COUNT(*) FROM fact_sales WHERE date_key NOT BETWEEN '2026-09-01' AND '2026-11-30';
-- BR-05
SELECT txn_id, qty, unit_price, amount, ROUND(qty*unit_price,2) AS expected FROM fact_sales
WHERE ABS(amount - qty*unit_price) > 0.05 LIMIT 20;
-- BR-06
SELECT txn_type, COUNT(*) FROM fact_sales
WHERE (txn_type='SALE' AND qty <= 0) OR (txn_type='REFUND' AND (qty >= 0 OR amount >= 0)) GROUP BY 1;
-- BR-07
SELECT f.txn_id, f.product_code, f.unit_price, p.list_price FROM fact_sales f JOIN dim_product p USING (product_code)
WHERE p.category='FUEL' AND (f.unit_price <= 0 OR ABS(f.unit_price - p.list_price) > 0.2 * p.list_price) LIMIT 20;
-- BR-08
SELECT f.txn_id, f.loyalty_id FROM fact_sales f LEFT JOIN dim_loyalty l USING (loyalty_id)
WHERE f.loyalty_id IS NOT NULL AND l.loyalty_id IS NULL;
-- BR-09
SELECT station_id, '[' || region || ']' FROM dim_station
WHERE region <> TRIM(region) OR city <> TRIM(city) OR station_name <> TRIM(station_name);
-- BR-10
SELECT txn_type, COUNT(*) FROM fact_sales GROUP BY 1;
-- BR-11
SELECT COALESCE(payment_method,'<NULL>'), COUNT(*) FROM fact_sales
WHERE payment_method IS NULL OR payment_method NOT IN ('CARD','UPI','CASH','FLEET') GROUP BY 1;
-- BR-12
SELECT COUNT(*) FROM fact_sales f JOIN dim_product p USING (product_code) WHERE f.category <> p.category;

-- ---------- LAB 4 ----------
-- 4.3 ATV correct vs dashboard formula
SELECT ROUND(SUM(amount) / SUM(txn_type='SALE'), 2) AS atv_per_brd,
       ROUND(SUM(amount) / COUNT(DISTINCT loyalty_id), 2) AS atv_as_dashboard_computes
FROM fact_sales;
-- 4.4 fuel volume
SELECT ROUND(SUM(CASE WHEN category='FUEL' THEN qty END), 2) AS fuel_litres_brd,
       ROUND(SUM(qty), 2) AS all_qty_dashboard FROM fact_sales;
-- 4.6 MoM
WITH m AS (SELECT SUBSTR(date_key,1,7) ym, SUM(amount) rev FROM fact_sales GROUP BY 1)
SELECT ROUND((n.rev - o.rev) / o.rev * 100, 2) AS mom_pct_brd,
       ROUND((o.rev - n.rev) / n.rev * 100, 2) AS mom_pct_dashboard
FROM m n, m o WHERE n.ym='2026-11' AND o.ym='2026-10';
-- 4.7 region (raw vs trimmed)
SELECT '[' || s.region || ']' AS raw_region, ROUND(SUM(f.amount),2) FROM fact_sales f JOIN dim_station s USING (station_id) GROUP BY s.region;
SELECT TRIM(s.region) AS region, ROUND(SUM(f.amount),2) FROM fact_sales f JOIN dim_station s USING (station_id) GROUP BY 1;
-- 4.8 top 5 by revenue (correct) vs by litres (dashboard)
SELECT station_id, ROUND(SUM(amount),2) AS rev, ROUND(SUM(qty),2) AS qty FROM fact_sales GROUP BY 1 ORDER BY rev DESC LIMIT 5;
SELECT station_id, ROUND(SUM(amount),2) AS rev, ROUND(SUM(qty),2) AS qty FROM fact_sales GROUP BY 1 ORDER BY qty DESC LIMIT 5;
-- 4.9 payment
SELECT COALESCE(payment_method,'(Blank)'), ROUND(SUM(amount),2) FROM fact_sales GROUP BY 1 ORDER BY 2 DESC;
-- 4.10 slicer combination
SELECT ROUND(SUM(f.amount),2) AS net_rev, SUM(f.txn_type='SALE') AS txns, ROUND(SUM(f.qty),2) AS litres
FROM fact_sales f JOIN dim_station s USING (station_id)
WHERE TRIM(s.region)='South' AND f.date_key LIKE '2026-10%' AND f.category='FUEL';
-- 4.11 distinct customers incl. non-members
SELECT COUNT(DISTINCT f.loyalty_id) AS all_ids, COUNT(DISTINCT l.loyalty_id) AS real_members
FROM fact_sales f LEFT JOIN dim_loyalty l USING (loyalty_id);

-- ---------- LAB 5 ----------
-- 5.2 breaches
WITH sold AS (SELECT date_key, station_id, product_code, SUM(qty) AS litres FROM fact_sales WHERE category='FUEL' GROUP BY 1,2,3),
recon AS (
  SELECT d.date_key, d.station_id, d.product_code, d.opening_litres, d.delivery_litres, d.closing_dip_litres,
         d.opening_litres + d.delivery_litres - COALESCE(s.litres,0) AS book_closing
  FROM fact_tank_dips d LEFT JOIN sold s USING (date_key, station_id, product_code))
SELECT date_key, station_id, product_code, ROUND(book_closing,1) AS book, closing_dip_litres AS dip,
       ROUND(closing_dip_litres - book_closing,1) AS variance,
       ROUND((closing_dip_litres - book_closing) / (opening_litres + delivery_litres) * 100, 2) AS var_pct
FROM recon WHERE ABS(closing_dip_litres - book_closing) > 0.005 * (opening_litres + delivery_litres)
ORDER BY ABS(var_pct) DESC LIMIT 20;
-- 5.3 breaches per region (run on r1.0 and r1.1)
WITH sold AS (SELECT date_key, station_id, product_code, SUM(qty) AS litres FROM fact_sales WHERE category='FUEL' GROUP BY 1,2,3)
SELECT TRIM(st.region) AS region, COUNT(*) AS breaches
FROM fact_tank_dips d LEFT JOIN sold s USING (date_key, station_id, product_code) JOIN dim_station st USING (station_id)
WHERE ABS(d.closing_dip_litres - (d.opening_litres + d.delivery_litres - COALESCE(s.litres,0))) > 0.005 * (d.opening_litres + d.delivery_litres)
GROUP BY 1;

-- ---------- LAB 6 ----------
-- 6.4 the "duplicates" release 1.1 removed are real, different transactions
SELECT a.station_id, a.txn_ts, COUNT(DISTINCT a.txn_id) AS distinct_txns, GROUP_CONCAT(DISTINCT a.txn_id) AS ids
FROM stg_pos_feed_a a GROUP BY 1, 2 HAVING COUNT(DISTINCT a.txn_id) > 1 LIMIT 10;
-- 6.5 output totals by region per release
SELECT 'r1.0' rel, TRIM(region) region, COUNT(*) rows_, ROUND(SUM(net_amount),2) amt FROM r10.agg_daily_station_sales GROUP BY 2
UNION ALL
SELECT 'r1.1', TRIM(region), COUNT(*), ROUND(SUM(net_amount),2) FROM r11.agg_daily_station_sales GROUP BY 2 ORDER BY 2, 1;
