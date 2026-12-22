-- =====================================================================
-- LAB 3 - BUSINESS-RULE VALIDATION ON THE TARGET (fact_sales)
-- One query per rule in docs/01_business_requirements.md. Each query should return
-- ZERO rows when the rule is met (a "negative" test query). Non-zero = defect.
-- =====================================================================

-- BR-01  No duplicate txn_id
SELECT txn_id, COUNT(*) FROM fact_sales GROUP BY txn_id HAVING COUNT(*) > 1 LIMIT 20;

-- BR-02  Every station exists in dim_station
SELECT f.* FROM fact_sales f LEFT JOIN dim_station s ON s.station_id = f.station_id WHERE s.station_id IS NULL LIMIT 20;

-- BR-03  Every product exists in dim_product
-- TODO

-- BR-04  All dates within 2026-09-01 .. 2026-11-30
-- TODO

-- BR-05  amount = qty * unit_price (tolerance 0.05)
-- TODO

-- BR-06  SALE rows have qty > 0; REFUND rows have qty < 0 and amount < 0
-- TODO

-- BR-07  Fuel unit_price within +/-20% of dim_product.list_price
-- TODO

-- BR-08  loyalty_id is NULL or exists in dim_loyalty
-- TODO

-- BR-09  Text attributes are trimmed (no leading/trailing spaces) - check dim_station.region & friends
-- TODO

-- BR-10  REFUND rows are loaded (count by txn_type; compare with source)
-- TODO

-- BR-11  payment_method in ('CARD','UPI','CASH','FLEET') and NOT NULL
-- TODO

-- BR-12  category on fact matches dim_product.category for that product
-- TODO
