# Business UAT Script: Retail Sales Dashboard and Finance File (Release 1.1)

**UAT vs system testing:** in system testing you check that the build matches the spec. In UAT the **business user** checks that it works for their job, using business scenarios and business language. As the Testing Analyst you usually **prepare** the UAT scripts and data, **facilitate** the sessions, log defects and collect sign-off.

Run `python3 pipeline/etl.py --release 1.1`, then open `dashboard/index.html`.

| # | Persona | Scenario (business language) | Steps | Expected result | Actual | Pass/Fail |
|---|---|---|---|---|---|---|
| UAT-01 | Finance analyst | "I need total net revenue for the quarter for the board pack" | No filters, read Net Revenue | Matches the Finance file total and the ERP control total (use your SQL as the control) | | |
| UAT-02 | Finance analyst | "Refunds must reduce revenue" | Find a station with refunds; compare the dashboard with gross sales minus refunds | Net = Sales − Refunds | | |
| UAT-03 | South regional manager | "I want to see my region's October performance" | Region = South, Month = Oct 2026 | Revenue is in line with other regions (no gaps), and every South station appears | | |
| UAT-04 | West regional manager | "Show me all my 10 stations" | Region = West | All 10 West stations are included in the totals | | |
| UAT-05 | Network performance lead | "Which 5 stations earn the most?" | Read the Top 5 table | Ranked by revenue, highest first | | |
| UAT-06 | Fleet sales manager | "How much revenue came through fleet cards?" | Payment Method visual | FLEET is shown with its revenue, and there's no "(Blank)" | | |
| UAT-07 | Marketing (loyalty) | "Is our average basket growing?" | Read ATV and MoM % | ATV is a sensible rupee value per transaction; MoM sign matches the month bars | | |
| UAT-08 | Operations | "Fuel volume sold this quarter, in litres" | Fuel Volume card, Category = All, then Category = FUEL | Same value both times (it is fuel-only by definition) | | |
| UAT-09 | Finance analyst | "Daily file balances to the dashboard" | Sum `net_amount` in `output/daily_station_sales_r1.1.csv` | Equals the dashboard Net Revenue | | |
| UAT-10 | Operations (HSSE) | "Show me tanks with a stock loss over 0.5%" | Run the Lab 5 breach query | Only genuine breaches. Each one is investigated. | | |

## Sign-off

| Role | Name | Decision (Go / No-Go / Go with conditions) | Date |
|---|---|---|---|
| Finance lead | | | |
| Network performance lead | | | |
| Testing analyst (facilitator) | | | |

**Conditions or open defects accepted:**

_A good UAT outcome is not always "pass". A well-argued **No-Go** that names the business impact (for example, "fleet revenue of ₹X is shown as Blank, so fleet account managers cannot use the report") is exactly what the business needs from you._
