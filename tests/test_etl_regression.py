"""
Automated regression suite for the Northstar Retail ETL.
Uses only the Python standard library (unittest + sqlite3) - nothing to install.

    python3 -m unittest discover -s tests -v              # tests the current warehouse
    ./run_regression.sh                                   # runs ETL 1.0 + 1.1 and tests both

Some tests are DONE (examples), the rest are TODO for you - replace self.skipTest(...)
with real assertions. A good automated data test:
  * is independent of the code under test (derive expectations from SOURCE + RULES)
  * gives a useful failure message (show counts and a few sample keys)
  * is repeatable (no dependence on run time, order, etc.)
"""
import os
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = Path(os.environ.get("DW_DB", ROOT / "warehouse" / "energy_dw.db"))
PERIOD = ("2026-09-01", "2026-11-30")


class EtlTestBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not DB.exists():
            raise unittest.SkipTest(f"{DB} missing - run the ETL first")
        cls.con = sqlite3.connect(DB)

    @classmethod
    def tearDownClass(cls):
        cls.con.close()

    def scalar(self, sql):
        return self.con.execute(sql).fetchone()[0]

    def rows(self, sql):
        return self.con.execute(sql).fetchall()


class TestCompleteness(EtlTestBase):
    """Is all the data there - no more, no less?"""

    def test_source_equals_target_plus_rejects(self):
        src = self.scalar("""SELECT (SELECT COUNT(DISTINCT txn_id) FROM stg_pos_feed_a)
                                  + (SELECT COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b)""")
        tgt = self.scalar("SELECT COUNT(DISTINCT txn_id) FROM fact_sales")
        rej = self.scalar("SELECT COUNT(DISTINCT txn_id) FROM etl_rejects")
        self.assertEqual(src, tgt + rej,
                         f"Recon gap: source={src} target={tgt} rejects={rej} -> {src - tgt - rej} records unaccounted for")

    def test_no_duplicate_business_keys(self):
        dups = self.rows("SELECT txn_id, COUNT(*) FROM fact_sales GROUP BY txn_id HAVING COUNT(*) > 1 LIMIT 5")
        n = self.scalar("SELECT COUNT(*) FROM (SELECT txn_id FROM fact_sales GROUP BY txn_id HAVING COUNT(*) > 1)")
        self.assertEqual(n, 0, f"{n} duplicated txn_id in fact_sales, e.g. {dups}")

    def test_refunds_are_loaded(self):
        src = self.scalar("""SELECT (SELECT COUNT(DISTINCT txn_id) FROM stg_pos_feed_a WHERE txn_type='REFUND')
                                  + (SELECT COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b WHERE Type='REFUND')""")
        tgt = self.scalar("SELECT COUNT(*) FROM fact_sales WHERE txn_type='REFUND'")
        self.assertGreater(tgt, 0, "No REFUND rows in fact_sales")
        self.assertEqual(src, tgt, f"REFUND rows: source={src} target={tgt}")

    def test_every_station_has_sales_every_month(self):
        missing = self.rows("""
            SELECT s.station_id, m.ym FROM dim_station s
            CROSS JOIN (SELECT DISTINCT year_month AS ym FROM dim_date) m
            LEFT JOIN (SELECT DISTINCT station_id, SUBSTR(date_key,1,7) AS ym FROM fact_sales) f
                   ON f.station_id = s.station_id AND f.ym = m.ym
            WHERE f.station_id IS NULL""")
        self.assertEqual(missing, [], f"{len(missing)} station-months with no sales, e.g. {missing[:5]}")

    def test_legitimate_same_second_transactions_not_dropped(self):
        self.skipTest("TODO: find txn_ids in stg_pos_feed_a that share station_id+txn_ts but are different "
                      "transactions, and assert all of them are in fact_sales")

    def test_feed_b_lubricants_loaded(self):
        self.skipTest("TODO: count LUB rows in stg_pos_feed_b (normalise ItemCode with UPPER(TRIM())) "
                      "and compare with fact_sales WHERE source_system='FEED_B' AND category='LUBRICANT'")


class TestAccuracy(EtlTestBase):
    """Are the values right?"""

    def test_amount_matches_source_exactly(self):
        diff = self.rows("""
            SELECT f.txn_id, a.amount, f.amount FROM fact_sales f
            JOIN (SELECT DISTINCT txn_id, amount FROM stg_pos_feed_a) a ON a.txn_id = f.txn_id
            WHERE ABS(CAST(a.amount AS REAL) - f.amount) > 0.001 LIMIT 5""")
        self.assertEqual(diff, [], f"fact amount differs from source, e.g. (txn, src, tgt) {diff}")

    def test_dates_within_reporting_period(self):
        n = self.scalar(f"SELECT COUNT(*) FROM fact_sales WHERE date_key NOT BETWEEN '{PERIOD[0]}' AND '{PERIOD[1]}'")
        self.assertEqual(n, 0)

    def test_feed_b_dates_match_source(self):
        self.skipTest("TODO: convert stg_pos_feed_b.TxnDateTime (DD/MM/YYYY) to ISO and assert it equals "
                      "fact_sales.date_key for every FEED_B txn")

    def test_amount_equals_qty_times_price(self):
        self.skipTest("TODO: BR-05 - assert no fact row has ABS(amount - qty*unit_price) > 0.05")


class TestConformity(EtlTestBase):
    """Do values follow the agreed formats and domains?"""

    def test_payment_method_domain(self):
        bad = self.rows("""SELECT COALESCE(payment_method,'<NULL>'), COUNT(*) FROM fact_sales
                           WHERE payment_method IS NULL OR payment_method NOT IN ('CARD','UPI','CASH','FLEET')
                           GROUP BY 1""")
        self.assertEqual(bad, [], f"Invalid payment_method values: {bad}")

    def test_dimension_text_is_trimmed(self):
        self.skipTest("TODO: BR-09 - assert no value in dim_station (region, city, station_name) has "
                      "leading/trailing spaces")

    def test_unknown_loyalty_ids_are_nulled(self):
        self.skipTest("TODO: BR-08 - assert every non-NULL fact_sales.loyalty_id exists in dim_loyalty")


class TestOutputs(EtlTestBase):
    """Pipeline OUTPUT testing: the report file must agree with the warehouse."""

    def test_daily_report_file_matches_fact(self):
        import csv
        rel = self.scalar("SELECT load_release FROM fact_sales LIMIT 1")
        path = ROOT / "output" / f"daily_station_sales_r{rel}.csv"
        with open(path, newline="") as f:
            file_total = round(sum(float(r["net_amount"]) for r in csv.DictReader(f)), 2)
        fact_total = round(self.scalar("SELECT SUM(amount) FROM fact_sales"), 2)
        self.assertAlmostEqual(file_total, fact_total, delta=1.0,
                               msg=f"report file total {file_total} != fact total {fact_total}")

    def test_report_file_has_expected_columns(self):
        self.skipTest("TODO: assert the CSV header is exactly "
                      "date_key,station_id,region,category,txn_lines,qty,net_amount")


if __name__ == "__main__":
    unittest.main(verbosity=2)
