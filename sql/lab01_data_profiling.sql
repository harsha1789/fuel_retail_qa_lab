-- =====================================================================
-- LAB 1 - DATA PROFILING (know your data before you test it)
-- Run:  python3 tools/run_sql.py sql/lab01_data_profiling.sql
-- Tables: stg_pos_feed_a, stg_pos_feed_b (raw, all TEXT), stg_stations, stg_products,
--         stg_loyalty_members, stg_tank_dips
-- Record each finding in templates/defect_log.csv (or as an observation).
-- =====================================================================

-- 1.1  Row counts of every staging table
SELECT 'feed_a' AS src, COUNT(*) AS row_count FROM stg_pos_feed_a
UNION ALL SELECT 'feed_b', COUNT(*) FROM stg_pos_feed_b
UNION ALL SELECT 'stations', COUNT(*) FROM stg_stations
UNION ALL SELECT 'products', COUNT(*) FROM stg_products;

-- 1.2  Duplicate check on the business key (txn_id) in feed A
SELECT txn_id, COUNT(*) AS copies
FROM stg_pos_feed_a
GROUP BY txn_id HAVING COUNT(*) > 1
ORDER BY copies DESC LIMIT 10;

-- 1.3  TODO: same duplicate check for feed B (column is TransactionNo)


-- 1.4  NULL / blank profiling - how many blanks per important column?
SELECT
  SUM(CASE WHEN TRIM(product_code) = '' THEN 1 ELSE 0 END) AS blank_product,
  SUM(CASE WHEN TRIM(station_id)   = '' THEN 1 ELSE 0 END) AS blank_station,
  SUM(CASE WHEN TRIM(loyalty_id)   = '' THEN 1 ELSE 0 END) AS blank_loyalty
FROM stg_pos_feed_a;

-- 1.5  Domain check: distinct values of categorical columns
SELECT txn_type, payment_method, COUNT(*) FROM stg_pos_feed_a GROUP BY 1, 2 ORDER BY 1, 2;

-- 1.6  TODO: distinct PayMode and Type values in feed B. What is different from feed A?


-- 1.7  TODO: distinct ItemCode values in feed B with their LENGTH(). Anything odd?
--      Hint: compare against stg_products.product_code


-- 1.8  Range check: min / max of numeric and date columns (remember they are TEXT in staging!)
SELECT MIN(CAST(qty AS REAL)) AS min_qty, MAX(CAST(qty AS REAL)) AS max_qty,
       MIN(CAST(unit_price AS REAL)) AS min_price, MAX(CAST(unit_price AS REAL)) AS max_price,
       MIN(txn_ts) AS first_ts, MAX(txn_ts) AS last_ts
FROM stg_pos_feed_a;

-- 1.9  TODO: Feed B TxnDateTime is DD/MM/YYYY. Why is MIN(TxnDateTime) on the raw text misleading?
--      Write a query that converts it to ISO (YYYY-MM-DD) using SUBSTR, then take MIN/MAX.


-- 1.10 Referential integrity: transactions whose station is not in the station master
SELECT a.station_id, COUNT(*) AS rows_
FROM stg_pos_feed_a a LEFT JOIN stg_stations s ON s.station_id = a.station_id
WHERE s.station_id IS NULL
GROUP BY a.station_id;

-- 1.11 TODO: transactions whose loyalty_id is not blank but not in stg_loyalty_members


-- 1.12 TODO: master data quality - look at DISTINCT region with LENGTH(region) in stg_stations
