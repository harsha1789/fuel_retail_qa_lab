-- =====================================================================
-- AUTOMATED DATA-QUALITY CHECKS  (run by tools/dq_runner.py)
-- Format of each check:
--   -- @check: <ID> | <description> | <Critical|High|Medium|Low>
--   <one SELECT returning ONE number = count of failing records.  0 = PASS>
-- Add your own checks at the bottom - the runner picks them up automatically.
-- md5() / hash32() are available (same as tools/run_sql.py).
-- =====================================================================

-- @check: RECON-01 | Source = target + rejects (no silent loss) | Critical
SELECT ABS(
  (SELECT COUNT(DISTINCT txn_id) FROM stg_pos_feed_a) + (SELECT COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b)
  - (SELECT COUNT(DISTINCT txn_id) FROM fact_sales) - (SELECT COUNT(DISTINCT txn_id) FROM etl_rejects));

-- @check: RECON-02 | Row-hash checksum: loaded rows match source on every column | Critical
SELECT COUNT(*) FROM fact_sales f
JOIN (SELECT DISTINCT txn_id, SUBSTR(txn_ts,1,10) d, UPPER(TRIM(product_code)) p, CAST(qty AS REAL) q,
                      CAST(amount AS REAL) a, UPPER(TRIM(payment_method)) pm FROM stg_pos_feed_a
      UNION ALL
      SELECT DISTINCT TransactionNo, SUBSTR(TxnDateTime,7,4)||'-'||SUBSTR(TxnDateTime,4,2)||'-'||SUBSTR(TxnDateTime,1,2),
                      UPPER(TRIM(ItemCode)), CAST(Quantity AS REAL), CAST(LineAmount AS REAL), UPPER(TRIM(PayMode))
      FROM stg_pos_feed_b) s ON s.txn_id = f.txn_id
WHERE hash32(printf('%s|%s|%.2f|%.2f|%s', s.d, s.p, s.q, s.a, s.pm))
   <> hash32(printf('%s|%s|%.2f|%.2f|%s', f.date_key, f.product_code, f.qty, f.amount, COALESCE(f.payment_method,'<NULL>')));

-- @check: RECON-03 | Finance aggregate equals fact (amount, per day/station/category) | High
SELECT COUNT(*) FROM (
  SELECT date_key, station_id, category, ROUND(SUM(amount),2) FROM fact_sales GROUP BY 1,2,3
  EXCEPT
  SELECT date_key, station_id, category, net_amount FROM agg_daily_station_sales);

-- @check: DUP-01 | No duplicate txn_id in fact_sales | Critical
SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM fact_sales;

-- @check: NULL-01 | Mandatory columns are populated | High
SELECT COUNT(*) FROM fact_sales
WHERE txn_id IS NULL OR date_key IS NULL OR station_id IS NULL OR product_code IS NULL
   OR amount IS NULL OR payment_method IS NULL;

-- @check: RI-01 | Every fact row joins to station, product and date dimensions | High
SELECT COUNT(*) FROM fact_sales f
LEFT JOIN dim_station s ON s.station_id = f.station_id
LEFT JOIN dim_product p ON p.product_code = f.product_code
LEFT JOIN dim_date d ON d.date_key = f.date_key
WHERE s.station_id IS NULL OR p.product_code IS NULL OR d.date_key IS NULL;

-- @check: BR-05 | amount = qty x unit_price (+/-0.05) | High
SELECT COUNT(*) FROM fact_sales WHERE ABS(amount - qty * unit_price) > 0.05;

-- @check: BR-06 | Refunds loaded (count equals source) | High
SELECT ABS((SELECT COUNT(DISTINCT txn_id) FROM stg_pos_feed_a WHERE txn_type='REFUND')
         + (SELECT COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b WHERE Type='REFUND')
         - (SELECT COUNT(*) FROM fact_sales WHERE txn_type='REFUND'));

-- @check: BR-08 | Unknown loyalty ids are NULLed | Medium
SELECT COUNT(*) FROM fact_sales f LEFT JOIN dim_loyalty l ON l.loyalty_id = f.loyalty_id
WHERE f.loyalty_id IS NOT NULL AND l.loyalty_id IS NULL;

-- @check: BR-09 | Dimension text trimmed (no leading/trailing spaces) | Medium
SELECT COUNT(*) FROM dim_station WHERE region <> TRIM(region) OR city <> TRIM(city) OR station_name <> TRIM(station_name);

-- @check: BND-01 | Boundary: dates within reporting period | High
SELECT COUNT(*) FROM fact_sales WHERE date_key < '2026-09-01' OR date_key > '2026-11-30';

-- @check: BND-02 | Boundary: first and last day of period loaded for every station | Medium
SELECT COUNT(*) FROM dim_station s, (SELECT '2026-09-01' d UNION ALL SELECT '2026-11-30') b
WHERE NOT EXISTS (SELECT 1 FROM fact_sales f WHERE f.station_id = s.station_id AND f.date_key = b.d);

-- @check: OUT-01 | Outliers: fuel sale > 200 litres or price outside +/-20% of list | Medium
SELECT COUNT(*) FROM fact_sales f JOIN dim_product p ON p.product_code = f.product_code
WHERE p.category = 'FUEL' AND (f.qty > 200 OR ABS(f.unit_price - p.list_price) > 0.2 * p.list_price);

-- @check: VOL-01 | Volume anomaly: no station-day (incl. zero-sale days) below 30% of station average | Medium
-- TRAP: a plain GROUP BY on fact_sales never shows days with ZERO rows - missing data is invisible.
-- Build the full station x date grid from the dimensions and LEFT JOIN the facts onto it.
WITH grid AS (SELECT s.station_id, d.date_key FROM dim_station s CROSS JOIN dim_date d),
     d AS (SELECT g.station_id, g.date_key, COUNT(f.txn_id) n
           FROM grid g LEFT JOIN fact_sales f ON f.station_id = g.station_id AND f.date_key = g.date_key
           GROUP BY 1, 2),
     a AS (SELECT station_id, AVG(n) avg_n FROM d GROUP BY 1)
SELECT COUNT(*) FROM d JOIN a USING (station_id) WHERE d.n < 0.3 * a.avg_n;

-- TODO: add your own checks below, e.g. payment_method domain, category consistency, tank breach count...
