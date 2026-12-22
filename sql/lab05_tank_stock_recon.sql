-- =====================================================================
-- LAB 5 - FUEL STOCK (WET STOCK) RECONCILIATION  - a classic fuel-retail control
-- For each station / fuel / day:
--     book closing   = opening dip + deliveries - net litres sold (sales minus refunds)
--     variance       = physical closing dip - book closing
--     breach if  |variance| > 0.5% of (opening dip + deliveries)
-- Breaches can mean a tank leak, theft, a pump calibration fault... or BAD DATA in the pipeline.
-- Your job: find the genuine breaches, and prove which "breaches" are really ETL defects.
-- =====================================================================

-- 5.1  Net fuel litres sold per station / product / day from the warehouse
SELECT date_key, station_id, product_code, ROUND(SUM(qty), 2) AS net_litres
FROM fact_sales WHERE category = 'FUEL'
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 LIMIT 10;

-- 5.2  TODO: Join 5.1 to fact_tank_dips and compute book_closing, variance, variance_pct.
--      Return only breaches, ordered by ABS(variance_pct) DESC.
--      (Days with no sales still need a row - think about which side of the join to LEFT JOIN from.)


-- 5.3  TODO: Count breaches per region. Run it on release 1.0 and on release 1.1
--      (python3 tools/run_sql.py --db warehouse/energy_dw_r1.0.db sql/lab05_tank_stock_recon.sql).
--      Why does release 1.0 show so many more breaches in some regions?


-- 5.4  TODO: For each breach, decide: genuine operational issue, or caused by a data defect?
--      Hint: a genuine breach still exists after you rebuild net litres straight from staging.
