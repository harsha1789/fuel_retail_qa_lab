-- =====================================================================
-- LAB 7 - SCALABLE RECONCILIATION TECHNIQUES  (the "large dataset" interview answer, hands-on)
--   Step A  Build a canonical (normalised) source so source and target are comparable
--   Step B  Checksum / hash comparison: table level -> partition level -> row level
--   Step C  Incremental, deterministic sampling for detailed column validation
--   Step D  FULL OUTER JOIN to classify every record: match / mismatch / missing / extra
--   Step E  Boundary conditions: nulls, duplicates, outliers
--   Step F  Automation -> tools/dq_runner.py   (see docs/03_lab_guide.md, Lab 11)
-- Run:  python3 tools/run_sql.py sql/lab07_scalable_recon.sql
-- Try it on BOTH releases: python3 pipeline/etl.py --release 1.0 (then 1.1) and re-run.
-- md5() and hash32() are provided by tools/run_sql.py (see the note there for SQL Server / Databricks).
-- =====================================================================

-- ---------------------------------------------------------------- STEP A
-- Normalise the source exactly the way the target SHOULD look (per the BRD).
-- Key point: you hash the BUSINESS meaning, not the raw text: same formats, same codes,
-- same rounding on both sides, otherwise every row "mismatches".
DROP VIEW IF EXISTS src_canon;
CREATE TEMP VIEW src_canon AS
SELECT txn_id, SUBSTR(txn_ts,1,10) AS date_key, station_id, UPPER(TRIM(product_code)) AS product_code,
       CAST(qty AS REAL) AS qty, CAST(amount AS REAL) AS amount, txn_type,
       UPPER(TRIM(payment_method)) AS payment_method, 'FEED_A' AS source_system
FROM (SELECT DISTINCT * FROM stg_pos_feed_a)
UNION ALL
SELECT TransactionNo, SUBSTR(TxnDateTime,7,4)||'-'||SUBSTR(TxnDateTime,4,2)||'-'||SUBSTR(TxnDateTime,1,2),
       SiteCode, UPPER(TRIM(ItemCode)), CAST(Quantity AS REAL), CAST(LineAmount AS REAL), Type,
       UPPER(TRIM(PayMode)), 'FEED_B'
FROM (SELECT DISTINCT * FROM stg_pos_feed_b);

-- One "row fingerprint" string per record. printf fixes number formatting; COALESCE makes NULL visible.
DROP TABLE IF EXISTS src_hashed;
CREATE TEMP TABLE src_hashed AS
SELECT txn_id, date_key, station_id, source_system,
       printf('%s|%s|%s|%s|%.2f|%.2f|%s|%s', txn_id, date_key, station_id, product_code, qty, amount,
              txn_type, COALESCE(payment_method,'<NULL>')) AS fp
FROM src_canon;

DROP TABLE IF EXISTS tgt_hashed;
CREATE TEMP TABLE tgt_hashed AS
SELECT txn_id, date_key, station_id, source_system,
       printf('%s|%s|%s|%s|%.2f|%.2f|%s|%s', txn_id, date_key, station_id, product_code, qty, amount,
              txn_type, COALESCE(payment_method,'<NULL>')) AS fp
FROM fact_sales;

-- Expected target = source minus the records the ETL legitimately rejected
DROP TABLE IF EXISTS src_expected;
CREATE TEMP TABLE src_expected AS
SELECT * FROM src_hashed WHERE txn_id NOT IN (SELECT txn_id FROM etl_rejects);

-- PERFORMANCE: hash ONCE into (temp) tables and index the join keys. Hashing inside a view means
-- re-hashing on every query, and joining un-indexed tables of millions of rows is a full scan each time.
CREATE INDEX IF NOT EXISTS ix_src_h ON src_hashed (txn_id);
CREATE INDEX IF NOT EXISTS ix_tgt_h ON tgt_hashed (txn_id);
CREATE INDEX IF NOT EXISTS ix_exp_h ON src_expected (txn_id);

-- ---------------------------------------------------------------- STEP B1: table-level checksum
-- One number per side. If these 3 values match, the tables are (almost certainly) identical:
-- you just compared every column of every row in one query. If not -> drill down (B2).
SELECT 'source (expected)' AS side, COUNT(*) AS row_count, SUM(hash32(fp)) AS checksum FROM src_expected
UNION ALL
SELECT 'target', COUNT(*), SUM(hash32(fp)) FROM tgt_hashed;

-- Why not just compare COUNT and SUM(amount)?  Because two rows can swap values, a code can be
-- mapped wrongly, a date can shift: count and sum stay the same. The hash covers every column.

-- ---------------------------------------------------------------- STEP B2: partition-level checksum
-- Split into partitions (date x source here; in real life date / region / batch) and compare.
-- Only the partitions that differ need row-level investigation -> this is what makes it scale.
WITH s AS (SELECT date_key, source_system, COUNT(*) n, SUM(hash32(fp)) h FROM src_expected GROUP BY 1, 2),
     t AS (SELECT date_key, source_system, COUNT(*) n, SUM(hash32(fp)) h FROM tgt_hashed   GROUP BY 1, 2)
SELECT COUNT(*) AS partitions_total,
       SUM(CASE WHEN s.h IS t.h AND s.n = t.n THEN 1 ELSE 0 END) AS partitions_matching,
       SUM(CASE WHEN s.h IS NOT t.h OR s.n IS NOT t.n THEN 1 ELSE 0 END) AS partitions_to_investigate
FROM s FULL OUTER JOIN t ON s.date_key = t.date_key AND s.source_system = t.source_system;

-- HOW TO READ IT
--   A few partitions differ        -> localised problem (a bad batch, day, site): drill into those only.
--   ALL partitions differ          -> systemic TRANSFORMATION defect (a rounding/mapping rule applied to
--                                     every row). Don't drill partition by partition - go to STEP C's
--                                     column-level check to see WHICH column is wrong.
--   Row counts equal, checksum not -> values changed (no rows lost).  Counts differ -> rows lost/added.

-- List the first mismatching partitions
WITH s AS (SELECT date_key, source_system, COUNT(*) n, SUM(hash32(fp)) h FROM src_expected GROUP BY 1, 2),
     t AS (SELECT date_key, source_system, COUNT(*) n, SUM(hash32(fp)) h FROM tgt_hashed   GROUP BY 1, 2)
SELECT COALESCE(s.date_key, t.date_key) AS date_key, COALESCE(s.source_system, t.source_system) AS src,
       s.n AS src_rows, t.n AS tgt_rows, s.h AS src_checksum, t.h AS tgt_checksum
FROM s FULL OUTER JOIN t ON s.date_key = t.date_key AND s.source_system = t.source_system
WHERE s.h IS NOT t.h OR s.n IS NOT t.n
ORDER BY 1 LIMIT 15;

-- ---------------------------------------------------------------- STEP B3: row level, ONLY inside one bad partition
-- TODO: pick a date from the list above and put it in both places below.
SELECT 'only in source' AS side, fp FROM src_expected WHERE date_key = '2026-10-04'
EXCEPT SELECT 'only in source', fp FROM tgt_hashed WHERE date_key = '2026-10-04'
UNION ALL
SELECT 'only in target', fp FROM (SELECT fp FROM tgt_hashed WHERE date_key = '2026-10-04'
                                   EXCEPT SELECT fp FROM src_expected WHERE date_key = '2026-10-04')
LIMIT 20;

-- ---------------------------------------------------------------- STEP C: incremental, deterministic sampling
-- hash32(txn_id) % 100 < N picks the SAME N% of records every run (repeatable, unlike RANDOM()),
-- spread evenly over dates/stations. Start at 1%, widen to 5%, 25%... only if defects appear.
SELECT 1 AS sample_pct, COUNT(*) AS sampled,
       SUM(CASE WHEN t.fp IS NULL OR t.fp <> s.fp THEN 1 ELSE 0 END) AS defects_in_sample
FROM src_expected s LEFT JOIN tgt_hashed t ON t.txn_id = s.txn_id
WHERE hash32(s.txn_id) % 100 < 1
UNION ALL
SELECT 5, COUNT(*), SUM(CASE WHEN t.fp IS NULL OR t.fp <> s.fp THEN 1 ELSE 0 END)
FROM src_expected s LEFT JOIN tgt_hashed t ON t.txn_id = s.txn_id
WHERE hash32(s.txn_id) % 100 < 5;

-- Stratified sample: guarantee every region is represented (a pure random sample can miss a small region)
SELECT TRIM(st.region) AS region, COUNT(*) AS sampled,
       SUM(CASE WHEN t.fp IS NULL OR t.fp <> s.fp THEN 1 ELSE 0 END) AS defects
FROM src_expected s JOIN dim_station st ON st.station_id = s.station_id
LEFT JOIN tgt_hashed t ON t.txn_id = s.txn_id
WHERE hash32(s.txn_id) % 100 < 2
GROUP BY 1;

-- Detailed column-by-column validation on the sample: WHICH column is wrong?
SELECT
  SUM(s.date_key       IS NOT f.date_key)       AS bad_date,
  SUM(s.product_code   IS NOT f.product_code)   AS bad_product,
  SUM(ROUND(s.qty,2)   IS NOT ROUND(f.qty,2))   AS bad_qty,
  SUM(ROUND(s.amount,2) IS NOT ROUND(f.amount,2)) AS bad_amount,
  SUM(s.payment_method IS NOT f.payment_method) AS bad_payment
FROM src_canon s JOIN fact_sales f ON f.txn_id = s.txn_id
WHERE hash32(s.txn_id) % 100 < 5;

-- ---------------------------------------------------------------- STEP D: FULL OUTER JOIN classification
-- Every record ends up in exactly one bucket. This is the definitive record-level recon.
-- Pre-aggregate both lookups into keyed tables first: a FULL OUTER JOIN against an un-indexed
-- subquery makes SQLite compare every row with every row (try the CTE version and time it!).
DROP TABLE IF EXISTS tgt_by_key;
CREATE TEMP TABLE tgt_by_key (txn_id TEXT PRIMARY KEY, fp TEXT, copies INT);
INSERT INTO tgt_by_key SELECT txn_id, MIN(fp), COUNT(*) FROM tgt_hashed GROUP BY txn_id;
DROP TABLE IF EXISTS rej_by_key;
CREATE TEMP TABLE rej_by_key (txn_id TEXT PRIMARY KEY, reject_reason TEXT);
INSERT INTO rej_by_key SELECT txn_id, MIN(reject_reason) FROM etl_rejects GROUP BY txn_id;

SELECT CASE
         WHEN t.txn_id IS NULL AND r.reject_reason IS NOT NULL THEN 'REJECTED: ' || r.reject_reason
         WHEN t.txn_id IS NULL      THEN 'MISSING IN TARGET (silent loss!)'
         WHEN s.txn_id IS NULL      THEN 'EXTRA IN TARGET'
         WHEN t.copies > 1          THEN 'DUPLICATED IN TARGET'
         WHEN s.fp = t.fp           THEN 'MATCH'
         ELSE                            'VALUE MISMATCH'
       END AS recon_status,
       COUNT(*) AS records
FROM src_hashed s
FULL OUTER JOIN tgt_by_key t ON t.txn_id = s.txn_id
LEFT JOIN rej_by_key r ON r.txn_id = s.txn_id
GROUP BY 1 ORDER BY 2 DESC;

-- TODO: show 10 example records for the 'VALUE MISMATCH' bucket with both fingerprints side by side.


-- ---------------------------------------------------------------- STEP E: boundary conditions
-- E1 NULLs per column (target)
SELECT COUNT(*) AS rows_, SUM(txn_id IS NULL) AS null_txn, SUM(station_id IS NULL) AS null_station,
       SUM(product_code IS NULL) AS null_product, SUM(amount IS NULL) AS null_amount,
       SUM(payment_method IS NULL) AS null_payment, SUM(loyalty_id IS NULL) AS null_loyalty
FROM fact_sales;

-- E2 Duplicates - exact and on the business key
SELECT (SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM fact_sales) AS extra_copies_of_keys,
       (SELECT COUNT(*) FROM (SELECT txn_id, qty, amount FROM fact_sales GROUP BY 1,2,3 HAVING COUNT(*) > 1)) AS exact_dup_groups;

-- E3 Outliers - z-score on fuel qty per transaction (|z| > 3). SQLite has no STDEV, so compute it.
WITH f AS (SELECT qty FROM fact_sales WHERE category = 'FUEL' AND txn_type = 'SALE'),
     m AS (SELECT AVG(qty) mu, SQRT(AVG(qty*qty) - AVG(qty)*AVG(qty)) sd FROM f)
SELECT ROUND(mu,2) AS mean_qty, ROUND(sd,2) AS sd_qty,
       (SELECT COUNT(*) FROM f, m WHERE ABS(f.qty - m.mu) / m.sd > 3) AS outliers_z3
FROM m;

-- NOTE: an outlier is a QUESTION, not a defect. Investigate it (a 4L synthetic oil really costs Rs 3,150).
-- Outlier rules work best per product/station, not across a whole mixed category.
-- E4 Outliers - IQR method on transaction amount by category (robust to skew)
WITH a AS (SELECT category, amount, ROW_NUMBER() OVER (PARTITION BY category ORDER BY amount) rn,
                  COUNT(*) OVER (PARTITION BY category) n
           FROM fact_sales WHERE txn_type = 'SALE'),
     q AS (SELECT category, MAX(CASE WHEN rn = CAST(n*0.25 AS INT) THEN amount END) q1,
                            MAX(CASE WHEN rn = CAST(n*0.75 AS INT) THEN amount END) q3 FROM a GROUP BY 1)
SELECT q.category, q1, q3, q3 + 1.5*(q3-q1) AS upper_fence,
       (SELECT COUNT(*) FROM a WHERE a.category = q.category AND (a.amount > q3 + 1.5*(q3-q1) OR a.amount < q1 - 1.5*(q3-q1))) AS outliers
FROM q;

-- E5 Edge values - min/max, zero, negative, first/last day of period
SELECT txn_type, MIN(qty), MAX(qty), MIN(amount), MAX(amount),
       SUM(amount = 0) AS zero_amount, MIN(date_key), MAX(date_key)
FROM fact_sales GROUP BY 1;

-- TODO E6: Boundary dates - count rows on 2026-09-01 and 2026-11-30 in source vs target
--          (off-by-one errors in date filters love the first and last day).
