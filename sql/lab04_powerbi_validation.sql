-- =====================================================================
-- LAB 4 - DASHBOARD / POWER BI VALIDATION
-- Open dashboard/index.html in a browser. For EACH visual:
--   1. Read the measure definition (click "DAX") and compare it with the BRD (section 5).
--   2. Write the SQL that produces the number the BRD says it should be.
--   3. Compare with the dashboard - with NO filters, then with slicers (month / region / category).
--   4. Record pass/fail in templates/test_cases.csv.
-- Tip: in the real job you'd use DAX Studio / "Performance Analyzer > Copy query" in Power BI
-- and compare with SQL against the source - the method is identical.
-- =====================================================================

-- 4.1  Net Revenue (all valid rows, sales + refunds)
SELECT ROUND(SUM(amount), 2) AS net_revenue FROM fact_sales;

-- 4.2  Transactions = number of SALE rows
SELECT COUNT(*) AS transactions FROM fact_sales WHERE txn_type = 'SALE';

-- 4.3  TODO: Avg Transaction Value per the BRD = Net Revenue / Transactions. Compare with the card.


-- 4.4  TODO: Fuel Volume (L) per the BRD = SUM(qty) for FUEL products only.


-- 4.5  Net revenue by month
SELECT SUBSTR(date_key, 1, 7) AS month, ROUND(SUM(amount), 2) AS net_revenue
FROM fact_sales GROUP BY 1 ORDER BY 1;

-- 4.6  TODO: MoM % for Nov vs Oct per the BRD = (Nov - Oct) / Oct * 100. Compare with the card.


-- 4.7  TODO: Net revenue by region. How many region values do you get? Why?


-- 4.8  TODO: Top 5 stations by Net Revenue. Compare the list and order with the table visual.


-- 4.9  TODO: Net revenue by payment method. Compare with the visual (look for "(Blank)").


-- 4.10 TODO: slicer test - Region = South, Month = Oct 2026, Category = FUEL.
--      Compute Net Revenue, Transactions and Fuel Volume in SQL and compare with the cards.


-- 4.11 TODO: Unique Customers - is DISTINCTCOUNT counting loyalty ids that are not real members?
