# Lab Guide: 10 hands-on labs (about 2 weeks at 1–2 hours a day)

Each lab maps to a line of the job description:
**Data validation · Regression · E2E testing · Business UAT · SQL · Power BI validation · Data reconciliation · Pipeline/output testing**

Rule of the lab: **write down every finding as a defect** in `templates/defect_log.csv` *before* you look at `solutions/`. Interviewers want stories like "I found X by doing Y, and its business impact was Z". This lab gives you those stories.

---

## Lab 0: Set up and explore (30 min)
```bash
cd fuel_retail_qa_lab   # the folder you cloned
python3 pipeline/etl.py --release 1.0          # build the warehouse (release 1.0)
python3 tools/run_sql.py -q "SELECT name FROM sqlite_master WHERE type='table'"
open dashboard/index.html                      # the "Power BI" dashboard
```
- Read `docs/01_business_requirements.md` end to end. Every test you write traces back to a BR-xx id.
- Optional: install **DBeaver** (free) or **DB Browser for SQLite** and open `warehouse/energy_dw.db`. A GUI SQL client is what you'd use at work.

## Lab 1: Data profiling, `sql/lab01_data_profiling.sql` (JD: data validation, SQL)
Profile both POS feeds: row counts, duplicates, blanks, domains, ranges, orphan keys.
**Deliverable:** a short "source data quality" note listing each issue, with its count and the BR it breaks.
*You should find at least 7 distinct data-quality issues across the two feeds and the station master.*

## Lab 2: Source-to-target reconciliation, `sql/lab02_source_to_target_recon.sql` (JD: data reconciliation)
Check the recon equation **source = target + rejects**. When it doesn't balance, find exactly which records went missing and why.
Then reconcile amounts (sums), dates (column-level compare) and the aggregate table.
*Ask yourself: Which region is almost empty? What kinds of rows disappear without being rejected?*

## Lab 3: Business-rule validation, `sql/lab03_business_rules.sql` (JD: data validation)
Write one "negative" query per rule. Each should return **0 rows** when the rule is met.
This is exactly how automated data-quality checks work in tools such as Great Expectations, dbt tests and Azure Data Factory validations.

## Lab 4: Power BI / dashboard validation, `sql/lab04_powerbi_validation.sql` (JD: Power BI validation)
1. Open `dashboard/index.html`. Click **DAX** on each visual and compare the formula with BRD section 5.
2. Recompute every KPI and visual in SQL, first with no filters and then with slicer combinations.
3. Test the slicers themselves: does each region appear once? Do all visuals respond?
4. Use **Export data (CSV)** to compare the visual's underlying rows with SQL.
*There are at least 5 dashboard defects. Some are in the DAX, and one comes from the data.*

**Bonus, the real thing:** run `python3 tools/export_for_powerbi.py`, load the CSVs into **Power BI Desktop** (needs Windows), write the BRD measures in DAX yourself, and confirm they match your SQL. Learn DAX Studio and Performance Analyzer → "Copy query", which testers use to see the query behind a visual.

## Lab 5: Wet-stock reconciliation, `sql/lab05_tank_stock_recon.sql` (JD: reconciliation, business context)
Build the tank variance report. Separate **genuine** breaches (possible leaks) from **false** breaches caused by ETL defects.
This is the kind of business-impact thinking an energy company values: *"bad data would have sent engineers to 300+ sites for nothing"*.

## Lab 6: Regression testing, release 1.0 → 1.1 (JD: regression)
```bash
./run_regression.sh            # builds both releases and runs the automated suite on each
python3 tools/run_sql.py sql/lab06_regression_compare.sql
```
Read the release notes at the top of lab06. For each "fix", **confirm it is fixed** (re-test). Then check everything else: **what broke that used to work?**
Compare `output/test_results_r1.0.txt` with `output/test_results_r1.1.txt`.
*Release 1.1 fixes several defects but introduces at least 2 new ones. One is hidden behind "no functional change".*

## Lab 7: End-to-end (E2E) trace (JD: E2E testing)
Pick 5 transactions and trace each one through **every layer**:
`source CSV → stg_* → fact_sales (or etl_rejects) → agg_daily_station_sales → output CSV → dashboard (filter to that station/month)`.
Choose a mix:
1. a normal Feed A fuel sale
2. a Feed B (South) sale on a day > 12 (for example 25/10/2026)
3. a REFUND
4. a Feed B lubricant row with a messy ItemCode
5. a duplicated txn_id

Record the expected and actual result at each layer in `templates/test_cases.csv`. This "one record, all layers" method is what E2E data testing means in interviews.

## Lab 8: Automate, `tests/test_etl_regression.py` (JD: regression, pipeline testing)
Replace each `self.skipTest("TODO ...")` with a real assertion. Run:
```bash
python3 -m unittest discover -s tests -v
```
Goal: your suite should **fail on every planted defect** in 1.0 and 1.1 and would pass on a correct pipeline. (Stretch goal: fix `pipeline/etl.py` yourself as release 1.2 so every test passes, then confirm with `solutions/compute_truth.py`.)

## Lab 9: Business UAT, `docs/04_uat_script.md` (JD: Business UAT)
Play the business user (a Finance analyst or a regional manager). Run the UAT scenarios on the dashboard and output file, written in business language. Decide **Go / No-Go** for release 1.1 and write the sign-off or rejection note.

## Lab 10: Report
Write a one-page **test summary report**: scope, what was executed, pass/fail counts, defects by severity, open risks and a recommendation. Then check yourself against `solutions/answer_key.md`.

```bash
python3 solutions/compute_truth.py     # generates solutions/answer_key.md (only once you're done!)
```

---

## Labs 11–12: The "large datasets" answer, hands-on

> *"For large datasets I use a scalable approach: checksum/hash comparison to quickly detect mismatches, incremental sampling for detailed validation, SQL full outer joins to find missing or mismatched records, boundary-condition checks (nulls, duplicates, outliers), and automation of repetitive checks with scripts or stored procedures."*

Each part of that sentence maps to something you run here:

| Claim | Where | What you'll see |
|---|---|---|
| Checksum / hash comparison | Lab 11 Step B, Lab 12 Steps 2–4 | One checksum per table, then per partition: 1.2M rows narrowed to the 3% of partitions that differ |
| Incremental sampling | Lab 11 Step C, Lab 12 Step 6 | Repeatable hash-based 1%→5% samples, stratified by region. **A 1% sample finds 0 of the 153 scattered defects.** Sampling checks transformation logic; it doesn't prove completeness. |
| Full outer joins | Lab 11 Step D, Lab 12 Step 5 | Every record classified as match / value mismatch / missing / extra / duplicated / rejected |
| Boundary conditions | Lab 11 Step E | Nulls, duplicates, z-score and IQR outliers, first and last day of the period |
| Automation | `tools/dq_runner.py` + `tests/dq_checks.sql`; `sql/tsql_stored_procedure_example.sql` | Metadata-driven checks, run history, CSV report, a quality gate that exits with code 1 |
| "Without performance issues" | Timings printed after every query | Full outer join against an unindexed subquery: **19 s → 0.05 s** with keyed temp tables (Lab 11); **56 s → 0.05 s** (Lab 12) |

### Lab 11: Scalable recon on the warehouse
```bash
python3 tools/run_sql.py --db warehouse/energy_dw_r1.0.db sql/lab07_scalable_recon.sql
python3 tools/run_sql.py --db warehouse/energy_dw_r1.1.db sql/lab07_scalable_recon.sql
```
In both releases **every** partition mismatches, which points to a systemic transformation bug (amounts truncated in 1.0, FLEET mapped to NULL in 1.1). The column-level sample tells you *which* column is wrong.

### Lab 12: Migration recon on 1.2 million rows
```bash
python3 tools/make_big_recon.py                     # ~2 s, ~190 MB
python3 tools/run_sql.py --db warehouse/big_recon.db sql/lab08_big_data_recon.sql
```
The migration team claims "counts and totals basically match". Step 1 shows why that proves nothing: swapped amounts leave the count *and* the sum unchanged. The hash drill-down finds all of the hidden defects in a few seconds. Check yourself with `solutions/big_recon_answers.json`.

### Automation
```bash
python3 tools/dq_runner.py --db warehouse/energy_dw_r1.0.db
python3 tools/dq_runner.py --db warehouse/energy_dw_r1.1.db
python3 tools/run_sql.py --db output/dq_history.db -q "SELECT release, check_id, status, failing_records FROM dq_results ORDER BY run_id"
```
Then add 3 checks of your own to `tests/dq_checks.sql`.

**Two lessons worth an interview story:**
1. **Missing data is invisible to GROUP BY.** VOL-01 only caught the 820 empty South station-days after it was rebuilt on a full station × date grid.
2. **A passing check doesn't prove the rule exists.** On 1.1, BR-05 (amount = qty × price) passes. The 7 bad rows weren't rejected; the faulty de-duplication silently dropped them.

---

### Commands cheat sheet
| Task | Command |
|---|---|
| Rebuild release 1.0 or 1.1 | `python3 pipeline/etl.py --release 1.0` |
| Run a SQL file | `python3 tools/run_sql.py sql/lab02_source_to_target_recon.sql` |
| Ad-hoc SQL | `python3 tools/run_sql.py -q "SELECT ..."` |
| Interactive SQL | `python3 tools/run_sql.py -i` |
| Query a specific release | `--db warehouse/energy_dw_r1.0.db` or use `r10.` / `r11.` prefixes |
| Automated tests | `python3 -m unittest discover -s tests -v` |
| Both releases + tests | `./run_regression.sh` |
| Regenerate source data | `python3 data/generate_data.py` (deterministic) |
| Automated DQ checks + quality gate | `python3 tools/dq_runner.py` |
| Build the 1.2M-row recon dataset | `python3 tools/make_big_recon.py` |
