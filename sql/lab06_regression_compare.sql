-- =====================================================================
-- LAB 6 - REGRESSION TESTING: RELEASE 1.0 vs RELEASE 1.1
-- Release notes for 1.1 (from the dev team):
--   * "Fixed duplicate transactions (added de-duplication)"
--   * "Refunds are now included"
--   * "Fixed South region date format"
--   * "Amount precision fixed"
--   * "Refactored payment method mapping (no functional change)"
-- Your job: (a) RE-TEST each fix (confirmation testing)
--           (b) REGRESSION-TEST everything else that worked in 1.0 - did anything break?
-- Both databases must exist: run the ETL for 1.0 and then 1.1 first.
-- r10 = release 1.0, r11 = release 1.1 (attached by tools/run_sql.py)
-- =====================================================================

-- 6.1  High-level comparison
SELECT 'r1.0' AS rel, COUNT(*) AS rows_, COUNT(DISTINCT txn_id) AS keys_, ROUND(SUM(amount),2) AS amount FROM r10.fact_sales
UNION ALL
SELECT 'r1.1', COUNT(*), COUNT(DISTINCT txn_id), ROUND(SUM(amount),2) FROM r11.fact_sales;

-- 6.2  Distribution compare by payment method (a "no functional change" refactor should give identical shares)
SELECT 'r1.0' AS rel, payment_method, COUNT(*) FROM r10.fact_sales GROUP BY 2
UNION ALL
SELECT 'r1.1', payment_method, COUNT(*) FROM r11.fact_sales GROUP BY 2
ORDER BY 2, 1;

-- 6.3  Records present in 1.0 but missing in 1.1 (feed A only - feed A was "not changed")
SELECT r.txn_id, r.station_id, r.txn_ts, r.product_code, r.amount
FROM (SELECT DISTINCT txn_id, station_id, txn_ts, product_code, amount FROM r10.fact_sales WHERE source_system='FEED_A') r
LEFT JOIN r11.fact_sales n ON n.txn_id = r.txn_id
WHERE n.txn_id IS NULL
LIMIT 20;

-- 6.4  TODO: For the rows found in 6.3 - check the source. Are they duplicates, or genuine
--      different transactions? (Look at stg_pos_feed_a for the same station + timestamp.)


-- 6.5  TODO: Compare the two output files (output/daily_station_sales_r1.0.csv vs r1.1.csv)
--      at total level: rows, SUM(net_amount) by region. Explain every difference.
--      (agg_daily_station_sales in r10 / r11 is the same data as the files.)


-- 6.6  TODO: Which defects from release 1.0 are STILL open in 1.1? Re-run lab03 on r1.1.
