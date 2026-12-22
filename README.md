# Fuel Retail QA Lab: hands-on data testing practice

A realistic, self-contained project for practising **data validation, data reconciliation, SQL, pipeline/output testing, Power BI validation, regression, E2E testing and business UAT**, set in an energy/fuel-retail business.

**The scenario:** Northstar Energy (a fictional company) runs 40 fuel stations across India. Point-of-sale data from two POS systems flows through an ETL pipeline into a SQL warehouse, which feeds a daily Finance file and a sales dashboard. The dev team has delivered **Release 1.0**, then a "bug-fix" **Release 1.1**. You are the Testing Analyst. Find what's wrong before the numbers reach the board pack.

There are **about 15 planted defects** (data, ETL, dashboard DAX and regressions), and an answer key lets you check yourself.

Needs only **Python 3 and a browser**. Nothing to install.

## Setup after cloning

The databases are not in this repo, so **build them first**. From the root of this repo:

```bash
python3 pipeline/etl.py --release 1.1     # build release 1.1
python3 pipeline/etl.py --release 1.0     # build release 1.0 last: the labs start from it
python3 tools/make_big_recon.py           # only for the big-data labs; needs about 300 MB of disk space
```

Run them in this order. They create the `warehouse/` and `output/` folders and the dashboard's data.

When you're ready to check your answers, create the answer key with `python3 solutions/compute_truth.py`. It writes `solutions/answer_key.md`.

### Files that are not in this repo

| Missing file or folder | What it is | Needed to run? | How to get it |
|---|---|---|---|
| `warehouse/energy_dw*.db` | The lab databases | **Yes** | The two `pipeline/etl.py` commands above |
| `dashboard/data.js` | Data behind the dashboard | **Yes**, for the dashboard | Same commands |
| `output/` | Finance files and test results | **Yes**, for the regression tests | Same commands |
| `warehouse/big_recon.db` | Large practice dataset, too big for GitHub | Only for the big-data labs | `python3 tools/make_big_recon.py` |
| `solutions/answer_key.md` | Answer key | No | `python3 solutions/compute_truth.py` |
| `docs/05_interview_prep.md` | Personal notes | No | Not shared. Nothing depends on it |

### Troubleshooting

- **`Database ... not found`, or an empty dashboard**: run the two `pipeline/etl.py` commands.
- **Port 8765 already in use**: another Recon Studio is running. Stop it with Ctrl-C, or change `PORT` in `studio/server.py`.
- **Some regression tests fail**: that's expected. They find the planted defects.

## New to reconciliation? Start with Recon Studio (visual walkthrough)
```bash
python3 studio/server.py          # opens http://127.0.0.1:8765 in your browser (Ctrl-C to stop)
```
- **Start here**: what reconciliation is, the 6-step process, 14 types of reconciliation (each with a *Try it* button).
- **6 hands-on scenarios** (32 questions): the answer first, then the evidence table on the left; the question and the SQL on the right.
- **5 guides**: Charts (when to use line, grouped/stacked bar, donut, sunburst… drawn live from the lab data),
  CTEs (Common Table Expressions, runnable), Saving cost, Power BI setup, Medallion architecture (Bronze/Silver/Gold, runnable).
- Hover over any dotted-underlined acronym (POS, ETL, DAX…) for its full form; the Glossary lists them all.

## Quick start (terminal)
```bash
python3 tools/run_sql.py sql/lab01_data_profiling.sql  # first SQL lab
open dashboard/index.html                              # the "Power BI" dashboard
```
Then follow **[docs/03_lab_guide.md](docs/03_lab_guide.md)**: 10 labs over about 2 weeks.

## What's inside
```
docs/
  01_business_requirements.md   BRD: business rules BR-01..12 and dashboard measure definitions (test basis)
  02_test_plan.md               example test plan (scope, levels, entry/exit, severity)
  03_lab_guide.md               START HERE: the hands-on labs
  04_uat_script.md              business UAT scenarios + sign-off
data/
  generate_data.py              deterministic generator (seed 42)
  source/                       POS feeds A & B, station/product/loyalty masters, tank dips
pipeline/etl.py                 SYSTEM UNDER TEST (releases 1.0 and 1.1)
warehouse/                      SQLite warehouse (current + one copy per release)
output/                         Finance daily file per release, test results
dashboard/index.html            Power BI-style dashboard with slicers, DAX view and export
sql/lab01..lab08_*.sql          SQL labs with worked examples and TODOs (07/08 = scalable recon, hashing, sampling)
sql/tsql_stored_procedure_example.sql   the SQL Server stored-procedure version of the DQ runner
tests/test_etl_regression.py    automated regression suite (some done, some TODO)
run_regression.sh               builds both releases and runs the suite on each
templates/                      test cases, defect log, traceability matrix (CSV, opens in Excel)
studio/                         Recon Studio: server.py, index.html, lessons.js (scenarios), guides.js, charts.js, terms.js (glossary)
tools/run_sql.py                SQL runner (file, -q query, -i interactive)
tools/export_for_powerbi.py     export tables to CSV for real Power BI Desktop practice
tools/dq_runner.py              automated DQ checks (tests/dq_checks.sql), history, quality gate
tools/make_big_recon.py         builds a 1.2M-row migration recon dataset with hidden defects
solutions/                      answer key + SQL solutions (don't peek until you're done)
```

## The data flow you're testing
```
POS Feed A (ISO dates) ─┐
                        ├─► stg_* (raw) ─► ETL rules ─► fact_sales / etl_rejects ─► agg_daily_station_sales ─► Finance CSV
POS Feed B (DD/MM/YYYY)─┘                       │                                                         └─► Dashboard
Masters (stations, products, loyalty) ─► dim_*  ┘
Tank dips ─► fact_tank_dips ─► wet-stock reconciliation (stock loss / leak detection)
```

## Practise on your own SQL tool
Open `warehouse/energy_dw.db` in **DBeaver** or **DB Browser for SQLite** if you'd rather use a GUI, which is closer to what you'd use at work. The SQL in these labs is standard and works with small changes on SQL Server, Azure Synapse or Databricks SQL.
