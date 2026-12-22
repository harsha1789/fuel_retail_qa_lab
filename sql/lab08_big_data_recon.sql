-- =====================================================================
-- LAB 8 - RECONCILING A MIGRATION OF 1.2 MILLION ROWS PER SIDE
-- Setup (once):  python3 tools/make_big_recon.py
-- Run:           python3 tools/run_sql.py --db warehouse/big_recon.db sql/lab08_big_data_recon.sql
--
-- The migration team says: "counts and totals basically match - please sign off".
-- Your job: prove whether src_txn (old platform) = tgt_txn (new platform), find EVERY bad record,
-- and do it without comparing 1.2M x 1.2M rows blindly. Watch the [timings] after each query.
-- =====================================================================

-- ---------------------------------------------------------------- STEP 1: the naive check
-- What most people do. Look closely: would you sign off on this?
SELECT 'src' AS side, COUNT(*) AS rows_, ROUND(SUM(amount),2) AS total_amount, ROUND(SUM(qty),2) AS total_qty,
       COUNT(DISTINCT txn_id) AS keys_, MIN(date_key), MAX(date_key) FROM src_txn
UNION ALL
SELECT 'tgt', COUNT(*), ROUND(SUM(amount),2), ROUND(SUM(qty),2), COUNT(DISTINCT txn_id), MIN(date_key), MAX(date_key) FROM tgt_txn;
-- Row difference is tiny and the amount difference is small - but a missing row and an extra row cancel out,
-- swapped values don't change totals at all, and a NULLed column changes neither. Totals can't prove equality.

-- ---------------------------------------------------------------- STEP 2: fingerprint every row ONCE
-- Hash all business columns into one integer per row, store it, index it.
DROP TABLE IF EXISTS src_h;
CREATE TEMP TABLE src_h AS
SELECT txn_id, market_id, date_key,
       hash32(printf('%s|%s|%s|%s|%s|%.2f|%.2f|%s|%s', txn_id, market_id, date_key, station_id, product_code,
                     qty, amount, txn_type, COALESCE(payment_method,'<NULL>'))) AS h
FROM src_txn;

DROP TABLE IF EXISTS tgt_h;
CREATE TEMP TABLE tgt_h AS
SELECT txn_id, market_id, date_key,
       hash32(printf('%s|%s|%s|%s|%s|%.2f|%.2f|%s|%s', txn_id, market_id, date_key, station_id, product_code,
                     qty, amount, txn_type, COALESCE(payment_method,'<NULL>'))) AS h
FROM tgt_txn;

CREATE INDEX IF NOT EXISTS ix_src_h ON src_h (market_id, date_key);
CREATE INDEX IF NOT EXISTS ix_tgt_h ON tgt_h (market_id, date_key);
CREATE INDEX IF NOT EXISTS ix_src_h_id ON src_h (txn_id);
CREATE INDEX IF NOT EXISTS ix_tgt_h_id ON tgt_h (txn_id);

-- ---------------------------------------------------------------- STEP 3: table-level checksum
SELECT 'src' AS side, COUNT(*) AS rows_, SUM(h) AS checksum FROM src_h
UNION ALL
SELECT 'tgt', COUNT(*), SUM(h) FROM tgt_h;

-- ---------------------------------------------------------------- STEP 4: hierarchical drill-down
-- Level 1: by market (50 partitions). Which markets differ?
DROP TABLE IF EXISTS bad_markets;
CREATE TEMP TABLE bad_markets AS
WITH s AS (SELECT market_id, COUNT(*) n, SUM(h) h FROM src_h GROUP BY 1),
     t AS (SELECT market_id, COUNT(*) n, SUM(h) h FROM tgt_h GROUP BY 1)
SELECT COALESCE(s.market_id, t.market_id) AS market_id, s.n AS src_rows, t.n AS tgt_rows
FROM s FULL OUTER JOIN t ON t.market_id = s.market_id
WHERE s.h IS NOT t.h OR s.n IS NOT t.n;

SELECT (SELECT COUNT(DISTINCT market_id) FROM src_h) AS markets_total,
       (SELECT COUNT(*) FROM bad_markets) AS markets_to_investigate;

-- Level 2: by market + day, ONLY inside the bad markets. (50 markets x 91 days = 4,550 partitions in total)
DROP TABLE IF EXISTS bad_partitions;
CREATE TEMP TABLE bad_partitions AS
WITH s AS (SELECT market_id, date_key, COUNT(*) n, SUM(h) h FROM src_h
           WHERE market_id IN (SELECT market_id FROM bad_markets) GROUP BY 1, 2),
     t AS (SELECT market_id, date_key, COUNT(*) n, SUM(h) h FROM tgt_h
           WHERE market_id IN (SELECT market_id FROM bad_markets) GROUP BY 1, 2)
SELECT COALESCE(s.market_id, t.market_id) AS market_id, COALESCE(s.date_key, t.date_key) AS date_key,
       s.n AS src_rows, t.n AS tgt_rows
FROM s FULL OUTER JOIN t ON t.market_id = s.market_id AND t.date_key = s.date_key
WHERE s.h IS NOT t.h OR s.n IS NOT t.n;

SELECT COUNT(*) AS partitions_to_investigate,
       ROUND(100.0 * COUNT(*) / (SELECT COUNT(*) FROM (SELECT DISTINCT market_id, date_key FROM src_h)), 2) AS pct_of_all_partitions,
       SUM(src_rows) AS src_rows_in_them
FROM bad_partitions;

-- Level 3: row-level compare ONLY in the bad partitions (a tiny fraction of 1.2M rows)
DROP TABLE IF EXISTS suspect_rows;
CREATE TEMP TABLE suspect_rows AS
SELECT s.txn_id FROM src_h s JOIN bad_partitions p ON p.market_id = s.market_id AND p.date_key = s.date_key
UNION
SELECT t.txn_id FROM tgt_h t JOIN bad_partitions p ON p.market_id = t.market_id AND p.date_key = t.date_key;
CREATE INDEX IF NOT EXISTS ix_suspect ON suspect_rows (txn_id);
CREATE INDEX IF NOT EXISTS ix_src_txn_id ON src_txn (txn_id);
CREATE INDEX IF NOT EXISTS ix_tgt_txn_id ON tgt_txn (txn_id);

-- ---------------------------------------------------------------- STEP 5: FULL OUTER JOIN on the suspects only
-- Pull the suspect rows from each side into small KEYED tables first (joining two un-indexed
-- subqueries is the classic slow-query mistake - it took ~60s here; keyed tables take <1s).
DROP TABLE IF EXISTS s_sus;
CREATE TEMP TABLE s_sus AS SELECT * FROM src_txn WHERE txn_id IN (SELECT txn_id FROM suspect_rows);
CREATE UNIQUE INDEX IF NOT EXISTS ix_s_sus ON s_sus (txn_id);
DROP TABLE IF EXISTS t_sus;
CREATE TEMP TABLE t_sus AS SELECT * FROM tgt_txn WHERE txn_id IN (SELECT txn_id FROM suspect_rows);
CREATE UNIQUE INDEX IF NOT EXISTS ix_t_sus ON t_sus (txn_id);

SELECT CASE
         WHEN t.txn_id IS NULL THEN 'MISSING IN TARGET'
         WHEN s.txn_id IS NULL THEN 'EXTRA IN TARGET'
         WHEN s.date_key <> t.date_key THEN 'DATE CHANGED'
         WHEN s.payment_method IS NOT t.payment_method THEN 'PAYMENT CHANGED'
         WHEN s.amount <> t.amount THEN 'AMOUNT CHANGED'
         WHEN s.qty <> t.qty OR s.product_code <> t.product_code OR s.station_id <> t.station_id THEN 'OTHER CHANGE'
         ELSE 'MATCH'
       END AS status,
       COUNT(*) AS records
FROM s_sus s FULL OUTER JOIN t_sus t ON t.txn_id = s.txn_id
GROUP BY 1 ORDER BY 2 DESC;

-- TODO 5a: list the AMOUNT CHANGED rows with src amount, tgt amount and the difference.
--          You should see two different patterns. What are they, and which one would a SUM check never catch?


-- TODO 5b: are the "extra in target" rows copies of real rows with a new id? (hint: join on everything except txn_id)


-- ---------------------------------------------------------------- STEP 6: what would SAMPLING have found?
-- Deterministic 1% sample, full column compare. Compare 'defects_found' with STEP 5's total.
SELECT COUNT(*) AS sampled_rows,
       SUM(CASE WHEN t.txn_id IS NULL OR t.h <> s.h THEN 1 ELSE 0 END) AS defects_found
FROM src_h s LEFT JOIN tgt_h t ON t.txn_id = s.txn_id
WHERE s.h % 100 = 0;
-- LESSON: sampling is for DETAILED checks of transformation logic (systemic bugs show up in any sample).
-- It is NOT a completeness control - rare, scattered defects slip through. Use hash/partition recon
-- for 100% coverage, then sample for the deep, column-by-column, human-eyes validation.

-- ---------------------------------------------------------------- STEP 7 (stretch)
-- TODO: time a brute-force full outer join of all 1.2M rows (no drill-down), using the hashes:
--   SELECT COUNT(*) FROM src_h s FULL OUTER JOIN tgt_h t ON t.txn_id = s.txn_id WHERE s.h IS NOT t.h;
-- Then DROP INDEX ix_tgt_h_id; and try again (stop with Ctrl-C if it runs too long).
-- Compare with the drill-down timings. On 500M rows in Databricks / Synapse, which would you run first,
-- and what would you partition by?
