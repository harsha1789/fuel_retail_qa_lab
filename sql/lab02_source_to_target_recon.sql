-- =====================================================================
-- LAB 2 - SOURCE-TO-TARGET RECONCILIATION  (the core of data/ETL testing)
-- Golden rule:  source rows  =  target rows  +  rejected rows  (+ documented exclusions)
-- If that equation does not balance, data is being lost (or invented) silently.
-- Run against each release:
--   python3 pipeline/etl.py --release 1.0 && python3 tools/run_sql.py sql/lab02_source_to_target_recon.sql
-- =====================================================================

-- 2.1  The recon equation by source system
WITH src AS (
  SELECT 'FEED_A' AS source_system, COUNT(DISTINCT txn_id) AS src_rows FROM stg_pos_feed_a
  UNION ALL
  SELECT 'FEED_B', COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b
),
tgt AS (SELECT source_system, COUNT(DISTINCT txn_id) AS tgt_rows FROM fact_sales GROUP BY 1),
rej AS (SELECT source_system, COUNT(DISTINCT txn_id) AS rej_rows FROM etl_rejects GROUP BY 1)
SELECT s.source_system, s.src_rows, COALESCE(t.tgt_rows,0) AS tgt_rows, COALESCE(r.rej_rows,0) AS rej_rows,
       s.src_rows - COALESCE(t.tgt_rows,0) - COALESCE(r.rej_rows,0) AS unexplained_gap
FROM src s LEFT JOIN tgt t USING (source_system) LEFT JOIN rej r USING (source_system);

-- 2.2  Reject reasons summary - do they make sense against the business rules?
SELECT source_system, reject_reason, COUNT(*) FROM etl_rejects GROUP BY 1, 2 ORDER BY 1, 3 DESC;

-- 2.3  Find the MISSING records (source txn_ids in neither target nor rejects) - feed A
SELECT a.txn_type, a.product_code, COUNT(*) AS missing_rows
FROM (SELECT DISTINCT txn_id, txn_type, product_code FROM stg_pos_feed_a) a
LEFT JOIN fact_sales f   ON f.txn_id = a.txn_id
LEFT JOIN etl_rejects r  ON r.txn_id = a.txn_id
WHERE f.txn_id IS NULL AND r.txn_id IS NULL
GROUP BY 1, 2 ORDER BY 3 DESC;

-- 2.4  TODO: same "missing records" query for feed B. Which ItemCode values go missing, and why?


-- 2.5  Duplicates in target (should be zero - txn_id is the business key)
SELECT COUNT(*) AS dup_keys FROM (SELECT txn_id FROM fact_sales GROUP BY txn_id HAVING COUNT(*) > 1);

-- 2.6  Measure reconciliation: total amount, source (valid rows) vs target
--      Compare the amount of each txn_id that IS loaded, source vs target.
SELECT ROUND(SUM(CAST(a.amount AS REAL)), 2) AS src_amount,
       ROUND(SUM(f.amount), 2)                AS tgt_amount,
       ROUND(SUM(CAST(a.amount AS REAL)) - SUM(f.amount), 2) AS diff
FROM (SELECT DISTINCT * FROM stg_pos_feed_a) a JOIN fact_sales f ON f.txn_id = a.txn_id;

-- 2.7  TODO: column-level compare - list 10 txn_ids where fact amount <> source amount (feed A).
--      What pattern do you see?


-- 2.8  TODO: date compare for feed B - list rows where fact date_key differs from the
--      DD/MM/YYYY date in the source. (Convert with SUBSTR(TxnDateTime,7,4)||'-'||SUBSTR(...)...)


-- 2.9  TODO: transformation check - payment_method in fact must be one of CARD/UPI/CASH/FLEET, never NULL


-- 2.10 TODO: aggregate table check - agg_daily_station_sales must equal a fresh GROUP BY on fact_sales.
--      Write a query that returns ONLY the rows where they differ (EXCEPT is useful here).
