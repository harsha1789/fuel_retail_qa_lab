# Test Plan: Retail Sales Data Platform, Release 1.0 / 1.1

> A filled-in example you can adapt. Interviewers often ask "how would you plan testing for a data pipeline?", and this document is your answer.

## 1. Objective
Confirm that POS data is loaded **completely and accurately** into the warehouse, that the business rules are applied, that the Finance output file and the dashboard show correct numbers, and that Release 1.1 does not break what worked in 1.0.

## 2. Scope
| In scope | Out of scope |
|---|---|
| Source file validation (profiling, schema, domains) | POS terminal hardware/software |
| ETL transformations and business rules BR-01 to BR-12 | Performance/load testing beyond one full run |
| Source-to-target reconciliation (counts, sums, column level) | Security testing |
| Finance output file | |
| Dashboard measures, visuals and slicers | |
| Wet-stock reconciliation report | |
| Regression testing for release 1.1, and business UAT | |

## 3. Test levels and types
| Level / type | What | How |
|---|---|---|
| Data profiling | Know the source: counts, nulls, duplicates, domains, ranges | SQL (Lab 1) |
| Data validation | Each business rule holds on the target | SQL "negative" queries that should return 0 rows (Lab 3) |
| Reconciliation | Source = target + rejects; sums match; column-level compare | SQL (Lab 2) |
| Pipeline/output testing | Output file matches the warehouse, with the agreed format and columns | Python tests + SQL |
| BI / report validation | Every visual matches SQL; measure logic matches the BRD; slicers work | Dashboard vs SQL (Lab 4) |
| Regression | Release 1.1 compared with 1.0; automated suite re-run | Lab 6 + `run_regression.sh` |
| End-to-end (E2E) | One transaction traced from source file → staging → fact → output file → dashboard | Lab 7 (in docs/03) |
| UAT | Business users run business scenarios and sign off | docs/04_uat_script.md |

## 4. Entry criteria
- Source files received for the full period, with the BRD signed off
- ETL deployed to the test environment, with release notes received
- Test data and SQL access available

## 5. Exit criteria
- 100% of planned test cases executed
- No open Critical or High defects
- Source-to-target recon balances (gap = 0)
- Dashboard KPIs match SQL to ±₹1
- UAT sign-off from the Finance and Network Performance leads

## 6. Defect severity
| Severity | Meaning | Example |
|---|---|---|
| Critical | Wrong financial numbers reported or data lost at scale | South region transactions rejected |
| High | Wrong numbers in a specific area, with no workaround | Refunds missing from net revenue |
| Medium | Wrong but limited impact, or a workaround exists | Region with a trailing space |
| Low | Cosmetic | Label typo |

## 7. Risks
| Risk | Mitigation |
|---|---|
| Two source systems with different formats | Profile both feeds separately; test the mapping explicitly |
| Silent data loss (inner joins, filters) | Always reconcile counts, **including rejects** |
| Dashboard measures diverge from the BRD | Review the DAX and recompute every visual in SQL |
| A "bug-fix" release introduces regressions | Automated regression suite plus release compare |

## 8. Deliverables
Test cases (`templates/test_cases.csv`), defect log (`templates/defect_log.csv`), traceability matrix (`templates/rtm.csv`), test summary report, UAT sign-off.
